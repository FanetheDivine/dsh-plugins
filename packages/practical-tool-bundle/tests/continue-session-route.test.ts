// 快捷继续会话宿主路由测试：会话解析、空闲校验与空 retry 用户消息提交。
import { describe, expect, it, vi } from 'vitest';

import {
  apply,
  type ConnectionLike,
  type ContinueAgentLike,
  type ResolveAgentResultLike,
  registerContinueSessionRoute,
} from '../src/continue-session/index.ts';
import { CONTINUE_SESSION_PATH } from '../src/rows.ts';
import type { Context } from '../src/types.ts';

/** 被捕获的一条路由注册。 */
interface CapturedRoute {
  path: string;
  methods: string[];
  requestBody: string;
  fetch: (request: Request) => Response | Promise<Response>;
}

/** 假 connection：记录注册的路由。 */
function fakeConnection(): { connection: ConnectionLike; routes: CapturedRoute[] } {
  const routes: CapturedRoute[] = [];
  const connection: ConnectionLike = {
    fetch: {
      register: (route) => {
        routes.push(route);
        return () => undefined;
      },
    },
  };
  return { connection, routes };
}

/** 构造一个 POST JSON 请求。 */
function postRequest(body: string): Request {
  return new Request(`http://127.0.0.1${CONTINUE_SESSION_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
}

/** 构造一个可继续的假 Agent。 */
function fakeAgent(
  options: {
    runMaintenance?: boolean;
    status?: string;
    inbox?: {
      nextTurn?: readonly unknown[];
      nextStep?: readonly { source?: { kind?: string } }[];
    };
  } = {},
): ContinueAgentLike & {
  followup: ReturnType<typeof vi.fn>;
  runMaintenanceCalls: number;
} {
  const agent = {
    status: options.status ?? 'idle',
    inbox: options.inbox ?? { nextTurn: [], nextStep: [] },
    runMaintenanceCalls: 0,
    followup: vi.fn(),
  } as ContinueAgentLike & {
    followup: ReturnType<typeof vi.fn>;
    runMaintenanceCalls: number;
  };
  if (options.runMaintenance !== false) {
    agent.runMaintenance = async <T>(task: () => Promise<T>): Promise<T> => {
      agent.runMaintenanceCalls += 1;
      return task();
    };
  }
  return agent;
}

/** 注册路由并返回路由对象。 */
function setup(result: ResolveAgentResultLike | (() => Promise<ResolveAgentResultLike>)): {
  route: CapturedRoute;
  calls: string[];
} {
  const { connection, routes } = fakeConnection();
  const calls: string[] = [];
  const resolver = typeof result === 'function' ? result : async () => result;
  registerContinueSessionRoute(connection, async (sessionId) => {
    calls.push(sessionId);
    return resolver();
  });
  const route = routes[0];
  if (route === undefined) throw new Error('continue route not registered');
  return { route, calls };
}

describe('registerContinueSessionRoute', () => {
  it('注册 POST 路由并为空闲会话提交空 retry 用户消息', async () => {
    const agent = fakeAgent();
    const { route, calls } = setup({ agent });
    const response = await route.fetch(postRequest(JSON.stringify({ sessionId: ' session-1 ' })));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(route.path).toBe(CONTINUE_SESSION_PATH);
    expect(route.methods).toEqual(['POST']);
    expect(calls).toEqual(['session-1']);
    expect(agent.runMaintenanceCalls).toBe(1);
    expect(agent.followup).toHaveBeenCalledTimes(1);
    const message = agent.followup.mock.calls[0]?.[0] as {
      role?: string;
      content?: unknown[];
      source?: { kind?: string; rpcId?: unknown };
    };
    expect(message.role).toBe('user');
    expect(message.content).toEqual([]);
    expect(message.source?.kind).toBe('retry');
    expect(typeof message.source?.rpcId).toBe('string');
  });

  it('缺少 runMaintenance 的空闲 Agent 仍可提交继续', async () => {
    const agent = fakeAgent({ runMaintenance: false });
    const { route } = setup({ agent });
    const response = await route.fetch(postRequest(JSON.stringify({ sessionId: 'session-2' })));
    expect(response.status).toBe(200);
    expect(agent.followup).toHaveBeenCalledTimes(1);
  });

  it('非法 JSON 与缺少 sessionId 返回 400', async () => {
    const agent = fakeAgent();
    const { route, calls } = setup({ agent });

    const invalidJson = await route.fetch(postRequest('{'));
    expect(invalidJson.status).toBe(400);
    expect(await invalidJson.json()).toEqual({
      ok: false,
      error: 'invalid-request',
      message: 'request body must be valid JSON',
    });

    const missing = await route.fetch(postRequest(JSON.stringify({ sessionId: '   ' })));
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({
      ok: false,
      error: 'invalid-request',
      message: 'sessionId is required',
    });
    expect(calls).toHaveLength(0);
    expect(agent.followup).not.toHaveBeenCalled();
  });

  it('会话解析失败与异常返回对应状态码', async () => {
    const notFound = setup({ error: { code: 'session/not-found', message: 'missing' } });
    const response = await notFound.route.fetch(
      postRequest(JSON.stringify({ sessionId: 'session-missing' })),
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      ok: false,
      error: 'continue-failed',
      message: 'missing',
    });

    const busy = setup({ error: { code: 'session/agent-busy', message: 'busy' } });
    expect(
      (await busy.route.fetch(postRequest(JSON.stringify({ sessionId: 'session-busy' })))).status,
    ).toBe(409);

    const internal = setup({ error: { code: 'gateway/internal', message: 'broken' } });
    expect(
      (await internal.route.fetch(postRequest(JSON.stringify({ sessionId: 'session-broken' }))))
        .status,
    ).toBe(500);

    const thrown = setup(async () => {
      throw new Error('resolve failed');
    });
    const failed = await thrown.route.fetch(
      postRequest(JSON.stringify({ sessionId: 'session-throw' })),
    );
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({
      ok: false,
      error: 'continue-failed',
      message: 'resolve failed',
    });
  });

  it('运行中、有待处理输入或提交失败时拒绝继续', async () => {
    const running = fakeAgent({ status: 'running' });
    const runningSetup = setup({ agent: running });
    expect(
      (
        await runningSetup.route.fetch(
          postRequest(JSON.stringify({ sessionId: 'session-running' })),
        )
      ).status,
    ).toBe(409);
    expect(running.followup).not.toHaveBeenCalled();

    const queued = fakeAgent({ inbox: { nextTurn: [{}], nextStep: [] } });
    const queuedSetup = setup({ agent: queued });
    expect(
      (await queuedSetup.route.fetch(postRequest(JSON.stringify({ sessionId: 'session-queued' }))))
        .status,
    ).toBe(409);
    expect(queued.followup).not.toHaveBeenCalled();

    const steering = fakeAgent({
      inbox: { nextTurn: [], nextStep: [{ source: { kind: 'user' } }] },
    });
    const steeringSetup = setup({ agent: steering });
    expect(
      (
        await steeringSetup.route.fetch(
          postRequest(JSON.stringify({ sessionId: 'session-steering' })),
        )
      ).status,
    ).toBe(409);
    expect(steering.followup).not.toHaveBeenCalled();

    const failing = fakeAgent();
    failing.followup = vi.fn(() => {
      throw new Error('inbox closed');
    });
    const failingSetup = setup({ agent: failing });
    const failed = await failingSetup.route.fetch(
      postRequest(JSON.stringify({ sessionId: 'session-failing' })),
    );
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({
      ok: false,
      error: 'continue-failed',
      message: 'inbox closed',
    });
  });
});

describe('apply', () => {
  it('声明 connection 与 sessionController 依赖并注册路由', async () => {
    const agent = fakeAgent();
    const resolveAgent = vi.fn(async () => ({ agent }));
    const { connection, routes } = fakeConnection();
    const groups: string[][] = [];
    const ctx = {
      inject(deps: string[], callback: (scope: unknown) => void) {
        groups.push([...deps]);
        callback({
          connection,
          sessionController: { resolveAgent },
          effect: (fn: () => unknown) => {
            const disposer = fn();
            return typeof disposer === 'function' ? disposer : () => undefined;
          },
        } as unknown as Context);
        return () => undefined;
      },
    } as unknown as Context;

    apply(ctx);

    expect(groups).toEqual([['connection', 'sessionController']]);
    expect(routes.map((route) => route.path)).toEqual([CONTINUE_SESSION_PATH]);
    const response = await routes[0]!.fetch(
      postRequest(JSON.stringify({ sessionId: 'session-apply' })),
    );
    expect(response.status).toBe(200);
    expect(resolveAgent).toHaveBeenCalledWith('session-apply');
    expect(agent.followup).toHaveBeenCalledTimes(1);
  });
});
