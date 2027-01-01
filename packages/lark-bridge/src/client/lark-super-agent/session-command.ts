/** 输入框 `/manage` 命令：注册单个动作命令，按当前接管状态切换。 */

import {
  SESSION_MANAGE_COMMAND,
  type SessionControlRequest,
  type SessionControlResult,
} from '../../lark-super-agent/session-control-contract.ts';
import type { BridgeKey } from '../locales.ts';
import { runSessionAction, type SessionControlNotice } from './session-control.ts';
import type { SessionMenuControllerLike, WorkspacesLike } from './session-menu.ts';
import { isSessionControlAvailable } from './session-ui-logic.ts';

/** 客户端命令最小结构。 */
export interface CommandContributionLike {
  readonly name: string;
  label?(): string;
  description?(): string;
  available(session: { readonly sessionId: string }): boolean;
  readonly ui: {
    readonly kind: 'action';
    run(session: { readonly sessionId: string }): void;
  };
}

/** 宿主 commandUi 最小接口。 */
export interface CommandUiLike {
  register(contribution: CommandContributionLike): () => void;
}

/** 命令安装依赖。 */
export interface SessionCommandDeps {
  readonly commandUi?: CommandUiLike;
  readonly controller: SessionMenuControllerLike;
  readonly t: (key: BridgeKey) => string;
  readonly workspaces?: WorkspacesLike;
  readonly notify?: SessionControlNotice;
  readonly request?: (
    request: SessionControlRequest,
  ) => Promise<
    | { readonly ok: true; readonly data: SessionControlResult }
    | { readonly ok: false; readonly error: { code: string; message: string } }
  >;
}

/** 注册 `/manage` 命令；宿主服务缺席时返回空清理函数。 */
export function installSessionManageCommand(deps: SessionCommandDeps): () => void {
  const commandUi = deps.commandUi;
  if (commandUi === undefined) return () => undefined;
  const notify: SessionControlNotice = deps.notify ?? (() => undefined);
  return commandUi.register({
    name: SESSION_MANAGE_COMMAND,
    label: () => deps.t('session.command.label'),
    description: () => deps.t('session.command.description'),
    available: (session) => {
      const archived = deps.workspaces?.list?.getSnapshot().archivedSessionIds ?? [];
      return isSessionControlAvailable(deps.controller.getSnapshot(), session.sessionId, archived);
    },
    ui: {
      kind: 'action',
      run: (session) => {
        void runSessionAction(session.sessionId, 'toggle', {
          controller: deps.controller,
          ...(deps.request === undefined ? {} : { request: deps.request }),
          notify,
          t: deps.t,
        }).catch(() => undefined);
      },
    },
  });
}
