/** 会话接管动作执行：调用服务端、更新本地快照、刷新轮询并显示本地化反馈。 */

import type {
  SessionControlRequest,
  SessionControlRequestedAction,
  SessionControlResult,
} from '../../lark-super-agent/session-control-contract.ts';
import type { ApiResult } from '../api.ts';
import type { BridgeKey } from '../locales.ts';
import { requestSessionControl } from './session-control-api.ts';
import type { SessionControlController } from './session-status-controller.ts';
import { sessionActionSuccessKey, sessionControlErrorKey } from './session-ui-logic.ts';

/** 共享 Toast 回调。 */
export type SessionControlNotice = (message: string, success?: boolean) => void;

/** 动作执行依赖。 */
export interface SessionActionDeps {
  readonly controller: Pick<SessionControlController, 'refresh' | 'applyActionResult'>;
  readonly request?: (request: SessionControlRequest) => Promise<ApiResult<SessionControlResult>>;
  readonly notify?: SessionControlNotice;
  readonly t: (key: BridgeKey) => string;
}

/**
 * 执行一次接管或取消接管。
 * @returns 成功时为服务端结果，失败或请求异常时为 undefined。
 */
export async function runSessionAction(
  sessionId: string,
  action: SessionControlRequestedAction,
  deps: SessionActionDeps,
): Promise<SessionControlResult | undefined> {
  const request = deps.request ?? requestSessionControl;
  let result: ApiResult<SessionControlResult>;
  try {
    result = await request({ sessionId, action });
  } catch {
    deps.notify?.(deps.t('session.error.generic'), false);
    return undefined;
  }
  if (!result.ok) {
    deps.notify?.(deps.t(sessionControlErrorKey(result.error.code)), false);
    return undefined;
  }
  deps.controller.applyActionResult(result.data);
  try {
    await deps.controller.refresh();
  } catch {
    // 本地快照已更新；轮询失败时保留本地结果，等待下一次轮询校正。
  }
  deps.notify?.(deps.t(sessionActionSuccessKey(result.data.action)), true);
  return result.data;
}
