/** 浏览器调用 lark-super-agent 会话接管路由：读取状态快照与提交操作请求。 */
import type {
  SessionControlRequest,
  SessionControlResult,
  SessionControlStatus,
} from '../../lark-super-agent/session-control-contract.ts';
import {
  SESSION_CONTROL_MANAGE_PATH,
  SESSION_CONTROL_STATUS_PATH,
} from '../../lark-super-agent/session-control-contract.ts';
import type { ApiResult } from '../api.ts';

async function callSuperAgent<T>(path: string, init: RequestInit = {}): Promise<ApiResult<T>> {
  try {
    const response = await fetch(`${window.location.origin}${path}`, {
      ...init,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
    });
    const text = await response.text();
    let body: unknown;
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      return {
        ok: false,
        error: {
          code: response.ok ? 'invalid-response' : `http-${response.status}`,
          message: text.slice(0, 200),
        },
      };
    }
    const record =
      typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    if (record['ok'] === true) return { ok: true, data: record['data'] as T };
    const error =
      typeof record['error'] === 'object' && record['error'] !== null
        ? (record['error'] as Record<string, unknown>)
        : {};
    return {
      ok: false,
      error: {
        code: typeof error['code'] === 'string' ? error['code'] : 'unknown',
        message: typeof error['message'] === 'string' ? error['message'] : 'request failed',
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: { code: 'network', message: error instanceof Error ? error.message : String(error) },
    };
  }
}

/** 读取 lark-super-agent 行可用状态与当前被接管会话摘要。 */
export function fetchSessionControlStatus(): Promise<ApiResult<SessionControlStatus>> {
  return callSuperAgent<SessionControlStatus>(SESSION_CONTROL_STATUS_PATH, { method: 'GET' });
}

/** 提交界面接管或取消接管请求。 */
export function requestSessionControl(
  request: SessionControlRequest,
): Promise<ApiResult<SessionControlResult>> {
  return callSuperAgent<SessionControlResult>(SESSION_CONTROL_MANAGE_PATH, {
    method: 'POST',
    body: JSON.stringify(request),
  });
}
