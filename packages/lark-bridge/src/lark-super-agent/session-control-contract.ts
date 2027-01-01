/**
 * 浏览器与宿主共享的会话接管契约：路由路径、请求响应结构、命令名与稳定错误码。
 * 宿主路由、服务与客户端控制器都从此处读取同一份定义。
 */

/** 会话接管路由前缀。 */
export const SESSION_CONTROL_PREFIX = '/lark-super-agent/session';

/** 状态快照路由路径。 */
export const SESSION_CONTROL_STATUS_PATH = `${SESSION_CONTROL_PREFIX}/status`;

/** 接管与取消接管操作路由路径。 */
export const SESSION_CONTROL_MANAGE_PATH = `${SESSION_CONTROL_PREFIX}/manage`;

/** 输入框斜杠命令名称，不带前导斜杠。 */
export const SESSION_MANAGE_COMMAND = 'manage';

/** 客户端可请求的动作；`toggle` 由服务端按当前台账决定方向。 */
export type SessionControlRequestedAction = 'takeover' | 'release' | 'toggle';

/** 服务端实际执行的接管动作。 */
export type SessionControlAction = 'takeover' | 'release';

/** 被接管会话摘要。 */
export interface ManagedTaskSummary {
  readonly id: string;
  readonly title: string;
  readonly sessionId: string;
}

/** 会话接管状态接口返回的数据。 */
export interface SessionControlStatus {
  /** 路由存在即说明 `lark-super-agent` 行已启用。 */
  readonly active: true;
  /** 调度工作区可用且任务台账可读。 */
  readonly available: boolean;
  readonly tasks: readonly ManagedTaskSummary[];
  /** 桥接状态文件记录的调度会话标识。 */
  readonly dispatchSessionId: string | null;
}

/** 会话接管操作请求体。 */
export interface SessionControlRequest {
  readonly sessionId: string;
  readonly action: SessionControlRequestedAction;
}

/** 会话接管操作成功结果。 */
export interface SessionControlResult {
  readonly sessionId: string;
  readonly action: SessionControlAction;
  readonly taskId: string;
  readonly title: string;
}

/** 会话接管业务错误码。 */
export const SESSION_CONTROL_ERROR_CODES = [
  'invalid-request',
  'invalid-session',
  'dispatch-session',
  'archived-session',
  'already-managed',
  'not-managed',
  'session-not-found',
  'workspace-unavailable',
  'ledger-invalid',
  'service-unavailable',
  'internal',
] as const;

/** 会话接管业务错误码类型。 */
export type SessionControlErrorCode = (typeof SESSION_CONTROL_ERROR_CODES)[number];

/** 判断字符串是否为已定义的会话接管错误码。 */
export function isSessionControlErrorCode(value: string): value is SessionControlErrorCode {
  return (SESSION_CONTROL_ERROR_CODES as readonly string[]).includes(value);
}
