/** 被接管会话的侧栏标题样式：按会话标识生成规则并随状态快照更新。 */
import {
  escapeCssString,
  managedSessionIds,
  type SessionControlSnapshot,
} from './session-ui-logic.ts';

/** 样式元素 id。 */
export const SESSION_TITLE_STYLE_ID = 'dsh-plugin-lark-bridge-session-titles';

/** 样式控制器最小接口。 */
export interface StyleControllerLike {
  getSnapshot(): SessionControlSnapshot;
  subscribe(listener: () => void): () => void;
}

/** 最小样式元素结构。 */
export interface StyleElementLike {
  id: string;
  textContent: string;
  remove(): void;
}

/** 最小文档结构，便于在非浏览器环境安全降级。 */
export interface StyleDocumentLike {
  head: { append(node: StyleElementLike): void };
  createElement(tag: 'style'): StyleElementLike;
}

/** 生成命中侧栏会话行标题的 CSS 选择器。 */
export function sessionTitleSelector(sessionId: string): string {
  return `[data-row-key="session:${escapeCssString(sessionId)}"] > span:nth-of-type(2)`;
}

/** 根据状态快照生成标题样式文本；没有目标会话时返回空串。 */
export function sessionTitleStyleText(snapshot: SessionControlSnapshot): string {
  const ids = managedSessionIds(snapshot);
  return ids
    .map(
      (sessionId) =>
        `${sessionTitleSelector(sessionId)} { color: var(--dsw-alias-link); font-weight: 600; }`,
    )
    .join('\n');
}

/** 安装被接管会话标题样式并返回清理函数；没有文档时返回空清理函数。 */
export function installSessionTitleStyles(
  controller: StyleControllerLike,
  doc?: StyleDocumentLike,
): () => void {
  const target =
    doc ??
    (typeof document === 'undefined' ? undefined : (document as unknown as StyleDocumentLike));
  if (target === undefined) return () => undefined;

  const style = target.createElement('style');
  style.id = SESSION_TITLE_STYLE_ID;
  style.textContent = sessionTitleStyleText(controller.getSnapshot());
  target.head.append(style);
  const unsubscribe = controller.subscribe(() => {
    style.textContent = sessionTitleStyleText(controller.getSnapshot());
  });
  return () => {
    unsubscribe();
    style.remove();
  };
}
