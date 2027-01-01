/** 会话接管界面纯逻辑：快照判定、动作方向、样式目标与错误码本地化映射。 */

import type {
  ManagedTaskSummary,
  SessionControlAction,
  SessionControlRequestedAction,
} from '../../lark-super-agent/session-control-contract.ts';
import type { BridgeKey } from '../locales.ts';

/** 浏览器端保存的会话接管快照。 */
export interface SessionControlSnapshot {
  readonly active: boolean;
  readonly loaded: boolean;
  readonly available: boolean;
  readonly tasks: readonly ManagedTaskSummary[];
  readonly dispatchSessionId: string | null;
}

/** 初始快照：行尚未确认启用。 */
export const EMPTY_SESSION_CONTROL: SessionControlSnapshot = {
  active: false,
  loaded: false,
  available: false,
  tasks: [],
  dispatchSessionId: null,
};

/** 错误码到前端字典键的映射。 */
const SESSION_CONTROL_ERROR_KEYS: Readonly<Record<string, BridgeKey>> = {
  'invalid-request': 'session.error.invalidRequest',
  'invalid-session': 'session.error.invalidSession',
  'dispatch-session': 'session.error.dispatchSession',
  'archived-session': 'session.error.archivedSession',
  'already-managed': 'session.error.alreadyManaged',
  'not-managed': 'session.error.notManaged',
  'session-not-found': 'session.error.sessionNotFound',
  'workspace-unavailable': 'session.error.workspaceUnavailable',
  'ledger-invalid': 'session.error.ledgerInvalid',
  'service-unavailable': 'session.error.serviceUnavailable',
  internal: 'session.error.internal',
};

/** 会话是否已被接管。 */
export function isManagedSession(snapshot: SessionControlSnapshot, sessionId: string): boolean {
  return snapshot.tasks.some((task) => task.sessionId === sessionId);
}

/** 当前快照下是否可以向该会话提供接管入口。 */
export function isSessionControlAvailable(
  snapshot: SessionControlSnapshot,
  sessionId: string,
  archivedIds: readonly string[] = [],
): boolean {
  if (!snapshot.active || !snapshot.available) return false;
  if (sessionId.trim() === '') return false;
  if (snapshot.dispatchSessionId === sessionId) return false;
  if (archivedIds.includes(sessionId)) return false;
  return true;
}

/** 会话菜单应执行的显式动作。 */
export function sessionActionFor(
  snapshot: SessionControlSnapshot,
  sessionId: string,
): SessionControlRequestedAction {
  return isManagedSession(snapshot, sessionId) ? 'release' : 'takeover';
}

/** 菜单动作的本地化文案键。 */
export function sessionActionLabelKey(managed: boolean): BridgeKey {
  return managed ? 'session.release' : 'session.takeover';
}

/** 操作成功提示的本地化文案键。 */
export function sessionActionSuccessKey(action: SessionControlAction): BridgeKey {
  return action === 'takeover' ? 'session.takeover.done' : 'session.release.done';
}

/** 需要显示蓝色加粗标题的会话标识，保持首次出现顺序并去重。 */
export function managedSessionIds(snapshot: SessionControlSnapshot): string[] {
  if (!snapshot.active || !snapshot.available) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const task of snapshot.tasks) {
    if (task.sessionId === '' || task.sessionId === snapshot.dispatchSessionId) continue;
    if (seen.has(task.sessionId)) continue;
    seen.add(task.sessionId);
    ids.push(task.sessionId);
  }
  return ids;
}

/** 错误码到本地化提示键的映射；未知码回退到通用失败。 */
export function sessionControlErrorKey(code: string): BridgeKey {
  return SESSION_CONTROL_ERROR_KEYS[code] ?? 'session.error.generic';
}

/** 转义 CSS 带引号字符串中的反斜杠、引号与控制字符。 */
export function escapeCssString(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\n', '\\a ')
    .replaceAll('\r', '\\d ')
    .replaceAll('\f', '\\c ');
}
