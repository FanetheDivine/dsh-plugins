// lark-super-agent 会话控制路由测试：状态与操作契约、请求校验、来源保护、错误映射与清理。
import { describe, expect, it, vi } from 'vitest';

import { BridgeError } from '../src/errors.ts';
import {
  registerSuperAgentRoutes,
  type SuperAgentRouteDeps,
  type SuperAgentServiceLike,
} from '../src/lark-super-agent/routes.ts';
import {
  SESSION_CONTROL_MANAGE_PATH,
  SESSION_CONTROL_STATUS_PATH,
  type SessionControlResult,
  type SessionControlStatus,
} from '../src/lark-super-agent/session-control-contract.ts';
import type { ConnectionLike, WebServerLike } from '../src/routes.ts';

const STATUS: SessionControlStatus = {
  active: true,
  available: true,
  tasks: [{ id: 'task-1', title: '任务一', sessionId: 'worker' }],
  dispatchSessionId: 'dispatch',
};

const RESULT: SessionControlResult = {
  sessionId: 'worker',
  action: 'takeover',
  taskId: 'task-1',
  title: '任务一',
};

function makeWebServer() {
  const routes = new Map<string, (req: unknown, res: unknown) => void | Promise<void>>();
  const webServer: WebServerLike = {
    getOrigin: () => 'http://127.0.0.1:1234',
    register: (route) => {
      routes.set(route.path, route.handler as (req: unknown, res: unknown) => void | Promise<void>);
      return () => routes.delete(route.path);
    },
  };
  return { webServer, routes };
}

function request(
  method: string,
  body = '',
  headers: Record<string, string> = {},
  remoteAddress = '127.0.0.1',
): {
  method: string;
  headers: Record<string, string>;
  socket: { remoteAddress: string };
  [Symbol.asyncIterator]: () => AsyncGenerator<Buffer>;
} {
  return {
    method,
    headers,
    socket: { remoteAddress },
    async *[Symbol.asyncIterator]() {
      if (body !== '') yield Buffer.from(body);
    },
  };
}

function response() {
  const captured = { status: 0, body: '', headers: {} as Record<string, string> };
  return {
    captured,
    res: {
      writeHead: (status: number, headers: Record<string, string>) => {
        captured.status = status;
        captured.headers = headers;
      },
      end: (body: string) => {
        captured.body = body;
      },
    },
  };
}

function setup(overrides: Partial<SuperAgentRouteDeps> = {}) {
  const { webServer, routes } = makeWebServer();
  const status = vi.fn(async () => STATUS);
  const apply = vi.fn(async (sessionId: string, action: 'takeover' | 'release' | 'toggle') =>
    action === 'release'
      ? { ...RESULT, sessionId, action: 'release' as const }
      : { ...RESULT, sessionId },
  );
  const service: SuperAgentServiceLike = {
    sessionControlStatus: status,
    applySessionAction: apply,
  };
  const logger = { warn: vi.fn() };
  const dispose = registerSuperAgentRoutes({
    webServer,
    service,
    logger,
    ...overrides,
  });
  return { routes, dispose, status, apply, logger };
}

function body(captured: { body: string }): Record<string, unknown> {
  return JSON.parse(captured.body) as Record<string, unknown>;
}

describe('lark-super-agent 会话控制路由', () => {
  it('注册状态与操作两条路由，清理函数移除它们', () => {
    const { routes, dispose } = setup();
    expect([...routes.keys()].sort()).toEqual([
      SESSION_CONTROL_MANAGE_PATH,
      SESSION_CONTROL_STATUS_PATH,
    ]);
    dispose();
    expect(routes.size).toBe(0);
  });

  it('GET status 返回服务快照并拒绝其他方法', async () => {
    const { routes, status } = setup();
    const { res, captured } = response();
    await routes.get(SESSION_CONTROL_STATUS_PATH)?.(request('GET'), res);
    expect(captured.status).toBe(200);
    expect(body(captured)).toEqual({ ok: true, data: STATUS });
    expect(status).toHaveBeenCalledOnce();

    const rejected = response();
    await routes.get(SESSION_CONTROL_STATUS_PATH)?.(request('POST', '{}'), rejected.res);
    expect(rejected.captured.status).toBe(400);
    expect(body(rejected.captured)).toMatchObject({
      ok: false,
      error: { code: 'method-not-allowed' },
    });
  });

  it('POST manage 校验并转交服务动作，返回执行结果', async () => {
    const { routes, apply } = setup();
    const { res, captured } = response();
    await routes.get(SESSION_CONTROL_MANAGE_PATH)?.(
      request('POST', JSON.stringify({ sessionId: 'worker', action: 'takeover' })),
      res,
    );
    expect(captured.status).toBe(200);
    expect(body(captured)).toEqual({ ok: true, data: RESULT });
    expect(apply).toHaveBeenCalledWith('worker', 'takeover');

    const toggle = response();
    await routes.get(SESSION_CONTROL_MANAGE_PATH)?.(
      request('POST', JSON.stringify({ sessionId: 'worker', action: 'toggle' })),
      toggle.res,
    );
    expect(body(toggle.captured)).toEqual({
      ok: true,
      data: { ...RESULT, action: 'takeover' },
    });

    const rejected = response();
    await routes.get(SESSION_CONTROL_MANAGE_PATH)?.(
      request('POST', JSON.stringify({ sessionId: 'worker', action: 'invalid' })),
      rejected.res,
    );
    expect(rejected.captured.status).toBe(400);
    expect(body(rejected.captured)).toMatchObject({
      ok: false,
      error: { code: 'invalid-request' },
    });

    const missing = response();
    await routes.get(SESSION_CONTROL_MANAGE_PATH)?.(request('POST', '{}'), missing.res);
    expect(missing.captured.status).toBe(400);
    expect(body(missing.captured)).toMatchObject({ ok: false, error: { code: 'invalid-request' } });

    const method = response();
    await routes.get(SESSION_CONTROL_MANAGE_PATH)?.(request('GET'), method.res);
    expect(method.captured.status).toBe(400);
    expect(body(method.captured)).toMatchObject({
      ok: false,
      error: { code: 'method-not-allowed' },
    });
  });

  it('拒绝损坏 JSON 与超出上限的请求体', async () => {
    const { routes, apply } = setup();
    const broken = response();
    await routes.get(SESSION_CONTROL_MANAGE_PATH)?.(request('POST', '{broken'), broken.res);
    expect(broken.captured.status).toBe(400);
    expect(body(broken.captured)).toMatchObject({ ok: false, error: { code: 'invalid-request' } });

    const oversizedBody = JSON.stringify({
      sessionId: 'worker',
      action: 'takeover',
      padding: 'x'.repeat(17 * 1024),
    });
    const oversized = response();
    await routes.get(SESSION_CONTROL_MANAGE_PATH)?.(request('POST', oversizedBody), oversized.res);
    expect(oversized.captured.status).toBe(400);
    expect(body(oversized.captured)).toMatchObject({
      ok: false,
      error: { code: 'invalid-request' },
    });
    expect(apply).not.toHaveBeenCalled();
  });

  it('沿用非回环、跨源与宿主 connection 校验', async () => {
    const requestRejection = vi.fn(() => 403);
    const connection: ConnectionLike = { requestRejection };
    const { routes, status, apply } = setup({ connection });

    const remote = response();
    await routes.get(SESSION_CONTROL_STATUS_PATH)?.(
      request('GET', '', {}, '203.0.113.10'),
      remote.res,
    );
    expect(remote.captured.status).toBe(403);
    expect(body(remote.captured)).toMatchObject({ ok: false, error: { code: 'forbidden' } });

    const crossOrigin = response();
    await routes.get(SESSION_CONTROL_MANAGE_PATH)?.(
      request('POST', JSON.stringify({ sessionId: 'worker', action: 'takeover' }), {
        origin: 'http://evil.example',
      }),
      crossOrigin.res,
    );
    expect(crossOrigin.captured.status).toBe(403);
    expect(body(crossOrigin.captured)).toMatchObject({ ok: false, error: { code: 'forbidden' } });

    const hostRejected = response();
    await routes.get(SESSION_CONTROL_STATUS_PATH)?.(
      request('GET', '', { origin: 'http://127.0.0.1:1234' }),
      hostRejected.res,
    );
    expect(hostRejected.captured.status).toBe(403);
    expect(requestRejection).toHaveBeenCalledOnce();
    expect(status).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });

  it('业务错误保留错误码与说明，内部错误只返回通用信息并记录警告', async () => {
    const { routes, apply, logger } = setup();
    apply.mockRejectedValueOnce(
      new BridgeError('already-managed', 'session worker is already managed'),
    );
    const business = response();
    await routes.get(SESSION_CONTROL_MANAGE_PATH)?.(
      request('POST', JSON.stringify({ sessionId: 'worker', action: 'takeover' })),
      business.res,
    );
    expect(business.captured.status).toBe(400);
    expect(body(business.captured)).toEqual({
      ok: false,
      error: { code: 'already-managed', message: 'session worker is already managed' },
    });

    apply.mockRejectedValueOnce(new Error('secret stack detail'));
    const internal = response();
    await routes.get(SESSION_CONTROL_MANAGE_PATH)?.(
      request('POST', JSON.stringify({ sessionId: 'worker', action: 'takeover' })),
      internal.res,
    );
    expect(internal.captured.status).toBe(500);
    expect(body(internal.captured)).toMatchObject({ ok: false, error: { code: 'internal' } });
    expect(internal.captured.body).not.toContain('secret stack detail');
    expect(logger.warn).toHaveBeenCalledOnce();
  });
});
