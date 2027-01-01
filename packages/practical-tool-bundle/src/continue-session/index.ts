/**
 * 「快捷继续会话」宿主路由：宿主公开 `session.prompt` 只接受可继续报错会话的空请求，
 * 本路由为其它空闲非 text 状态解析会话 Agent 并提交空 retry 用户消息。
 */
import { randomUUID } from 'node:crypto';
import { createUserMessage, type MessageSource } from '@deepseek-ai/dsh-llm';

import { CONTINUE_SESSION_PATH } from '../rows.ts';
import type { Context } from '../types.ts';
import { isRecord, jsonResponse } from '../utils.ts';

/** 子能力插件名。 */
export const name = 'continue-session';

/** 宿主 `connection.fetch` 最小接口。 */
export interface ConnectionLike {
  readonly fetch: {
    register(route: {
      path: string;
      methods: string[];
      requestBody: 'buffered';
      fetch: (request: Request) => Response | Promise<Response>;
    }): () => void;
  };
}

/** 会话收件箱最小结构。 */
interface InboxLike {
  readonly nextTurn?: readonly unknown[];
  readonly nextStep?: readonly {
    readonly source?: { readonly kind?: string };
  }[];
}

/** 空闲 Agent 最小结构。 */
export interface ContinueAgentLike {
  readonly status?: string;
  readonly inbox?: InboxLike;
  runMaintenance?<T>(task: () => Promise<T>): Promise<T>;
  followup(message: unknown): void;
}

/** 会话解析结果最小结构。 */
export interface ResolveAgentResultLike {
  readonly agent?: ContinueAgentLike;
  readonly error?: {
    readonly code?: string;
    readonly message?: string;
  };
}

/** 会话控制器解析入口最小结构。 */
export interface SessionControllerLike {
  resolveAgent(sessionId: string): Promise<ResolveAgentResultLike>;
}

/** 会话当前不可继续的稳定原因。 */
class ContinueUnavailable extends Error {}

/** 读取宿主服务（兼容 `ctx.get()` 与属性直接挂载）。 */
function readHostService<T>(ctx: Context, name: string): T | undefined {
  const host = ctx as unknown as {
    get?: (service: string) => unknown;
  } & Record<string, unknown>;
  if (typeof host.get === 'function') {
    const viaGet = host.get(name);
    if (viaGet !== undefined) return viaGet as T;
  }
  return host[name] as T | undefined;
}

/** 把未知错误转为可读文本。 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 判断收件箱是否还有阻止继续的真人输入。 */
function hasPendingHumanInput(inbox: InboxLike | undefined): boolean {
  if (inbox === undefined) return false;
  if ((inbox.nextTurn?.length ?? 0) > 0) return true;
  return (inbox.nextStep ?? []).some((message) => message.source?.kind === 'user');
}

/** 构造空 retry 用户消息。 */
function createEmptyRetryMessage(): unknown {
  const source = {
    kind: 'retry',
    rpcId: randomUUID(),
  } as unknown as MessageSource;
  return createUserMessage({ content: [], source });
}

/** 按会话解析错误映射 HTTP 状态码。 */
function resolveFailureStatus(code: string | undefined): number {
  if (code === 'session/not-found') return 404;
  if (code === 'session/agent-busy' || code === 'session/writer-held') return 409;
  return 500;
}

/**
 * 注册继续会话路由。
 * @param connection - 宿主 connection 服务。
 * @param resolveAgent - 会话 Agent 解析入口。
 * @returns 卸载函数。
 */
export function registerContinueSessionRoute(
  connection: ConnectionLike,
  resolveAgent: (sessionId: string) => Promise<ResolveAgentResultLike>,
): () => void {
  return connection.fetch.register({
    path: CONTINUE_SESSION_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return jsonResponse(
          { ok: false, error: 'invalid-request', message: 'request body must be valid JSON' },
          400,
        );
      }
      const sessionId =
        isRecord(body) && typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
      if (sessionId === '') {
        return jsonResponse(
          { ok: false, error: 'invalid-request', message: 'sessionId is required' },
          400,
        );
      }

      let result: ResolveAgentResultLike;
      try {
        result = await resolveAgent(sessionId);
      } catch (error) {
        return jsonResponse(
          { ok: false, error: 'continue-failed', message: messageOf(error) },
          500,
        );
      }
      if (result.agent === undefined) {
        const message = result.error?.message ?? 'session is unavailable';
        return jsonResponse(
          { ok: false, error: 'continue-failed', message },
          resolveFailureStatus(result.error?.code),
        );
      }

      const agent = result.agent;
      if (agent.status !== undefined && agent.status !== 'idle') {
        return jsonResponse(
          { ok: false, error: 'session-busy', message: 'session is not idle' },
          409,
        );
      }
      try {
        const submit = () => {
          if (hasPendingHumanInput(agent.inbox)) {
            throw new ContinueUnavailable('session has pending input');
          }
          agent.followup(createEmptyRetryMessage());
          return Promise.resolve();
        };
        if (typeof agent.runMaintenance === 'function') {
          await agent.runMaintenance(submit);
        } else {
          await submit();
        }
      } catch (error) {
        if (error instanceof ContinueUnavailable) {
          return jsonResponse({ ok: false, error: 'session-busy', message: error.message }, 409);
        }
        return jsonResponse(
          { ok: false, error: 'continue-failed', message: messageOf(error) },
          500,
        );
      }
      return jsonResponse({ ok: true });
    },
  });
}

/**
 * 在宿主服务就绪时注册继续会话路由。
 * @param ctx - 宿主上下文。
 */
export function apply(ctx: Context): void {
  ctx.inject(['connection', 'sessionController'], (injected) => {
    const scope = injected as Context;
    const connection = readHostService<ConnectionLike>(scope, 'connection');
    const controller = readHostService<SessionControllerLike>(scope, 'sessionController');
    if (connection === undefined || controller === undefined) return;
    scope.effect(
      () =>
        registerContinueSessionRoute(connection, (sessionId) => controller.resolveAgent(sessionId)),
      'dsh-plugin-practical-tool-bundle: continue-session route',
    );
  });
}
