/**
 * lark-super-agent 会话控制路由：读取接管状态快照与执行界面接管或取消接管。
 * 沿用主行的回环、同源与宿主连接校验，并返回稳定错误码。
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { BridgeError } from '../errors.ts';
import { type ConnectionLike, rejectReason, send, type WebServerLike } from '../routes.ts';
import {
  SESSION_CONTROL_MANAGE_PATH,
  SESSION_CONTROL_STATUS_PATH,
  type SessionControlRequestedAction,
  type SessionControlResult,
  type SessionControlStatus,
} from './session-control-contract.ts';

/** 请求体大小上限。 */
export const SESSION_CONTROL_BODY_LIMIT = 16 * 1024;

/** 路由依赖的服务最小接口。 */
export interface SuperAgentServiceLike {
  sessionControlStatus(): Promise<SessionControlStatus>;
  applySessionAction(
    sessionId: string,
    action: SessionControlRequestedAction,
    signal?: AbortSignal,
  ): Promise<SessionControlResult>;
}

/** 路由依赖。 */
export interface SuperAgentRouteDeps {
  readonly webServer: WebServerLike;
  readonly connection?: ConnectionLike;
  readonly service: SuperAgentServiceLike;
  readonly logger: { warn(message: string, ...args: unknown[]): void };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取请求体并限制大小。 */
async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    size += buffer.length;
    if (size > SESSION_CONTROL_BODY_LIMIT) {
      throw new BridgeError('invalid-request', 'request body is too large');
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** 解析并校验操作请求体。 */
async function readRequest(req: IncomingMessage): Promise<{
  sessionId: string;
  action: SessionControlRequestedAction;
}> {
  const text = await readBody(req);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new BridgeError('invalid-request', 'request body must be valid JSON');
  }
  if (!isRecord(parsed) || typeof parsed.sessionId !== 'string') {
    throw new BridgeError('invalid-request', 'request body needs a sessionId string');
  }
  const action = parsed.action;
  if (action !== 'takeover' && action !== 'release' && action !== 'toggle') {
    throw new BridgeError('invalid-request', 'request action must be takeover, release, or toggle');
  }
  return { sessionId: parsed.sessionId, action };
}

/** 处理一次路由请求并写回响应。 */
async function handle(
  deps: SuperAgentRouteDeps,
  path: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const reason = rejectReason(deps, req);
  if (reason !== undefined) {
    send(res, 403, { ok: false, error: { code: 'forbidden', message: reason } });
    return;
  }
  try {
    if (path === SESSION_CONTROL_STATUS_PATH) {
      if ((req.method ?? 'GET') !== 'GET') {
        throw new BridgeError('method-not-allowed', 'method not allowed');
      }
      send(res, 200, { ok: true, data: await deps.service.sessionControlStatus() });
      return;
    }
    if ((req.method ?? 'GET') !== 'POST') {
      throw new BridgeError('method-not-allowed', 'method not allowed');
    }
    const request = await readRequest(req);
    send(res, 200, {
      ok: true,
      data: await deps.service.applySessionAction(request.sessionId, request.action),
    });
  } catch (error) {
    if (error instanceof BridgeError && error.code !== 'internal') {
      send(res, 400, { ok: false, error: { code: error.code, message: error.message } });
      return;
    }
    const detail = error instanceof Error ? error.message : String(error);
    deps.logger.warn(`lark-super-agent: route ${path} failed: ${detail}`, error);
    send(res, 500, {
      ok: false,
      error: { code: 'internal', message: 'session control failed' },
    });
  }
}

/** 注册会话控制路由并返回清理函数。 */
export function registerSuperAgentRoutes(deps: SuperAgentRouteDeps): () => void {
  const disposers: Array<() => void> = [];
  for (const path of [SESSION_CONTROL_STATUS_PATH, SESSION_CONTROL_MANAGE_PATH]) {
    disposers.push(
      deps.webServer.register({
        kind: 'exact',
        path,
        handler: (req, res) => handle(deps, path, req, res),
      }),
    );
  }
  return () => {
    for (const dispose of disposers.splice(0).reverse()) dispose();
  };
}
