/** 会话菜单入口：为侧栏会话行与对话头部更多菜单注册动态接管动作。 */

import type { SessionControlResult } from '../../lark-super-agent/session-control-contract.ts';
import type { BridgeKey } from '../locales.ts';
import { runSessionAction, type SessionControlNotice } from './session-control.ts';
import {
  isManagedSession,
  isSessionControlAvailable,
  type SessionControlSnapshot,
  sessionActionFor,
  sessionActionLabelKey,
  sessionControlErrorKey,
} from './session-ui-logic.ts';

/** 菜单贡献 ID，两个目标共用同一个动作定义。 */
export const SESSION_CONTROL_MENU_ID = 'dsh-plugin-lark-bridge.session-control';

/** 菜单动作 ID。 */
export const SESSION_MENU_ACTION_ID = 'manage';

/** 侧栏会话行菜单排序，位于 fork 之后、copy ID 之前。 */
export const SESSION_MENU_ORDER = 350;

/** 对话头部更多菜单排序，位于导出之后、反馈之前。 */
export const SESSION_HEADER_MENU_ORDER = 250;

/** 最小可观察快照结构。 */
export interface ObservableSnapshotLike<T = unknown> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
}

/** 菜单目标值。 */
export interface MenuTargetLike {
  readonly sessionId: string;
  readonly displayTitle?: string;
}

/** 菜单动作最小结构。 */
export interface SessionMenuActionLike {
  readonly id: string;
  readonly label: string;
  readonly failureLabel?: string;
  readonly run?: () => void | Promise<void>;
}

/** 宿主 contextMenus 最小接口。 */
export interface ContextMenusLike {
  register(contribution: {
    readonly id: string;
    readonly target: 'session' | 'sessionHeader';
    readonly order: number;
    observe?(target: MenuTargetLike): readonly ObservableSnapshotLike<unknown>[];
    resolve(
      target: MenuTargetLike,
    ): readonly SessionMenuActionLike[] | Promise<readonly SessionMenuActionLike[]>;
  }): () => void;
  notify?(text: string, success?: boolean): void;
}

/** 工作区服务最小接口，用于隐藏已归档会话。 */
export interface WorkspacesLike {
  readonly list?: ObservableSnapshotLike<{
    readonly archivedSessionIds?: readonly string[];
  }>;
}

/** 控制器最小接口。 */
export interface SessionMenuControllerLike {
  getSnapshot(): SessionControlSnapshot;
  subscribe(listener: () => void): () => void;
  refresh(): Promise<void>;
  applyActionResult(result: SessionControlResult): void;
}

/** 菜单安装依赖。 */
export interface SessionMenuDeps {
  readonly contextMenus?: ContextMenusLike;
  readonly controller: SessionMenuControllerLike;
  readonly t: (key: BridgeKey) => string;
  readonly workspaces?: WorkspacesLike;
  readonly notify?: SessionControlNotice;
  readonly request?: (request: {
    sessionId: string;
    action: 'takeover' | 'release' | 'toggle';
  }) => Promise<
    | { readonly ok: true; readonly data: SessionControlResult }
    | { readonly ok: false; readonly error: { code: string; message: string } }
  >;
}

/** 注册会话接管菜单；宿主服务缺席时返回空清理函数。 */
export function installSessionControlMenus(deps: SessionMenuDeps): () => void {
  const contextMenus = deps.contextMenus;
  if (contextMenus === undefined) return () => undefined;

  const observe = (): readonly ObservableSnapshotLike<unknown>[] => {
    const sources: ObservableSnapshotLike<unknown>[] = [deps.controller];
    if (deps.workspaces?.list !== undefined) {
      sources.push(deps.workspaces.list);
    }
    return sources;
  };

  const resolve = (target: MenuTargetLike): readonly SessionMenuActionLike[] => {
    const snapshot = deps.controller.getSnapshot();
    const archived = deps.workspaces?.list?.getSnapshot().archivedSessionIds ?? [];
    if (!isSessionControlAvailable(snapshot, target.sessionId, archived)) return [];
    const managed = isManagedSession(snapshot, target.sessionId);
    const action = sessionActionFor(snapshot, target.sessionId);
    const notify: SessionControlNotice =
      deps.notify ??
      ((text, success) => {
        contextMenus.notify?.(text, success);
      });
    return [
      {
        id: SESSION_MENU_ACTION_ID,
        label: deps.t(sessionActionLabelKey(managed)),
        failureLabel: deps.t(sessionControlErrorKey('internal')),
        run: () =>
          runSessionAction(target.sessionId, action, {
            controller: deps.controller,
            ...(deps.request === undefined ? {} : { request: deps.request }),
            notify,
            t: deps.t,
          }).then(() => undefined),
      },
    ];
  };

  const disposers: Array<() => void> = [];
  disposers.push(
    contextMenus.register({
      id: SESSION_CONTROL_MENU_ID,
      target: 'session',
      order: SESSION_MENU_ORDER,
      observe,
      resolve,
    }),
  );
  disposers.push(
    contextMenus.register({
      id: SESSION_CONTROL_MENU_ID,
      target: 'sessionHeader',
      order: SESSION_HEADER_MENU_ORDER,
      observe,
      resolve,
    }),
  );
  return () => {
    for (const dispose of disposers.splice(0).reverse()) dispose();
  };
}
