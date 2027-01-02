/**
 * 「快捷继续会话」前端分包：判定会话消息与最后模型输出，
 * 通过可逆包装宿主输入框槽位条目在空闲禁用态显示继续按钮。
 */
import type { Context } from '@deepseek-ai/cordis';
import { type ComponentType, memo, useCallback, useMemo, useSyncExternalStore } from 'react';

import { CONTINUE_SESSION_PATH } from '../rows.ts';

/** 宿主输入框槽位名。 */
export const COMPOSER_BAR_SLOT = 'conversation.composer.bar';

/** 宿主 conversation 前端包名，用于定位内置 InputBar 条目。 */
export const CONTINUE_SESSION_HOST_MODULE = '@deepseek-ai/dsh-client-ui-conversation';

/** 用于触发槽位版本递增刷新已挂载视图的临时非碰撞键名。 */
const REFRESH_BUMP_KEY = '__dsh_practical_tools_continue_session_refresh__';

/** 合成继续判定使用的内部失败序号，与宿主真实序号不冲突。 */
export const SYNTHETIC_CONTINUATION_SEQ = -1;

/** 模型最后输出为 text 时发送的用户消息内容。 */
export const CONTINUE_MESSAGE = 'continue';

/** 日志前缀。 */
const LOG_PREFIX = '[dsh-plugin-practical-tool-bundle] continue-session:';

/** 空组件：仅用于临时注册刷新槽位版本号。 */
const NOOP_COMPONENT = () => null;

/** 单条事件窗口条目最小结构。 */
export interface ContinueEventEntryLike {
  readonly type: 'event' | 'transient';
  readonly event: {
    readonly type: string;
    readonly seq?: number;
    readonly data?: {
      readonly source?: { readonly kind?: string };
      readonly message?: { readonly content?: readonly ContinueContentBlockLike[] };
      readonly [key: string]: unknown;
    };
    readonly [key: string]: unknown;
  };
}

/** 助手消息内容块最小结构。 */
export interface ContinueContentBlockLike {
  readonly type?: string;
  readonly text?: string;
}

/** 继续可用状态与最后模型输出类型判定。 */
export interface ContinueAnalysis {
  readonly hasMessages: boolean;
  readonly lastOutputIsText: boolean;
}

/** 会话事件源最小结构。 */
export interface ContinueEventSourceLike {
  getSnapshot(): { readonly entries: readonly ContinueEventEntryLike[] };
  subscribe(listener: () => void): () => void;
}

/** 本地提交回执最小结构。 */
export interface ContinueSubmissionHandleLike {
  readonly requestId: string;
  abandon(): void;
}

/** 本地提交登记参数最小结构。 */
export interface ContinueSubmissionInputLike {
  readonly mode: 'queue' | 'steer';
  readonly text: string;
  readonly attachments: readonly unknown[];
}

/** 会话公开接口最小结构。 */
export interface ContinueSessionLike {
  prompt(
    content: readonly Record<string, unknown>[],
    mode: 'queue' | 'steer',
    signal?: AbortSignal,
    requestId?: string,
  ): Promise<unknown>;
  beginSubmission?(input: ContinueSubmissionInputLike): ContinueSubmissionHandleLike;
}

/** 会话绑定最小结构。 */
export interface ContinueSessionBindingLike {
  readonly eventSource?: ContinueEventSourceLike;
  readonly session?: ContinueSessionLike;
}

/** 会话服务最小结构。 */
export interface ContinueSessionsLike {
  binding(sessionId: string): ContinueSessionBindingLike | undefined;
}

/** 槽位条目最小结构。 */
export interface SlotEntryLike {
  component: unknown;
  readonly module?: string;
  readonly options?: {
    readonly key?: string;
    readonly priority?: number;
    readonly [key: string]: unknown;
  };
  readonly [key: string]: unknown;
}

/** 宿主 SlotCore 最小结构。 */
export interface SlotsRegistryLike {
  entries(key: string): readonly SlotEntryLike[];
  subscribe(key: string, fn: () => void): () => void;
  register?(
    options: { readonly name: string; readonly key?: string; readonly priority?: number },
    component: unknown,
  ): () => void;
}

/** 稳定的空事件窗口快照，避免无事件源时重复分配。 */
const EMPTY_EVENT_WINDOW = { entries: [] as readonly ContinueEventEntryLike[] };

/** 已由本分包包装的组件集合，避免同一组件重复嵌套包装。 */
const wrappedComponents = new WeakSet<object>();

/** 正在提交继续请求的会话集合，防止连续点击重复发送。 */
const continueInFlight = new Set<string>();

/** 输出一条告警日志。 */
function warnContinueSession(message: string): void {
  console.warn(`${LOG_PREFIX} ${message}`);
}

/** 判断对象是否为可加入 WeakSet 的组件引用。 */
function isComponentReference(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

/** 判断条目组件是否已经由本分包包装。 */
function isWrappedComponent(component: unknown): boolean {
  return isComponentReference(component) && wrappedComponents.has(component);
}

/**
 * 判定事件窗口是否存在用户或助手消息，以及最新用户输入后最后模型输出是否为非空 text。
 * @param entries - 会话事件窗口条目。
 * @returns 继续可用状态与最后输出判定。
 */
export function analyzeContinueState(entries: readonly ContinueEventEntryLike[]): ContinueAnalysis {
  let hasMessages = false;
  for (const item of entries) {
    if (item.type !== 'event') continue;
    const event = item.event;
    if (event.type === 'assistant/message') {
      hasMessages = true;
      continue;
    }
    if (event.type === 'user/message' && event.data?.source?.kind === 'user') {
      hasMessages = true;
    }
  }

  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const item = entries[index];
    if (item?.type !== 'event') continue;
    const event = item.event;
    if (event.type === 'user/message' && event.data?.source?.kind === 'user') {
      return { hasMessages, lastOutputIsText: false };
    }
    if (event.type === 'assistant/attempt') {
      return { hasMessages, lastOutputIsText: false };
    }
    if (event.type === 'assistant/message') {
      const content = event.data?.message?.content;
      const last = Array.isArray(content) ? content[content.length - 1] : undefined;
      const isText =
        last?.type === 'text' && typeof last.text === 'string' && last.text.trim() !== '';
      return { hasMessages, lastOutputIsText: isText };
    }
  }
  return { hasMessages, lastOutputIsText: false };
}

/**
 * 通过宿主继续路由为当前会话提交空继续请求。
 * @param sessionId - 目标会话 ID。
 * @param fetchImpl - 可替换的 fetch 实现，缺省使用全局 fetch。
 */
export async function requestEmptyContinue(
  sessionId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const response = await fetchImpl(CONTINUE_SESSION_PATH, {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId }),
  });
  if (response.ok) return;
  let message = `continue request failed (HTTP ${response.status})`;
  try {
    const body = (await response.json()) as { readonly message?: unknown };
    if (typeof body.message === 'string' && body.message !== '') message = body.message;
  } catch {
    // 非 JSON 错误回答保留状态码文案。
  }
  throw new Error(message);
}

/**
 * 定位当前会话输入框卡片所在的对话滚动容器并滚到物理底部。
 * @param sessionId - 目标会话 ID。
 */
export function scrollConversationToBottom(sessionId: string): void {
  if (typeof document === 'undefined') return;
  for (const card of document.querySelectorAll<HTMLElement>('[data-composer-session]')) {
    if (card.dataset.composerSession !== sessionId) continue;
    const scroller = card.closest<HTMLElement>('[data-conversation-scroll]');
    if (scroller !== null) scroller.scrollTop = scroller.scrollHeight;
    return;
  }
}

/** 判断宿主发送结果是否明确失败。 */
function isRejectedPromptResult(result: unknown): boolean {
  return typeof result === 'object' && result !== null && (result as { ok?: unknown }).ok === false;
}

/** 继续动作参数。 */
export interface PerformContinueActionParams {
  readonly sessionId: string;
  readonly binding: ContinueSessionBindingLike | undefined;
  readonly retry?: ((failureSeq: number) => void) | undefined;
  readonly failureSeq: number;
  readonly synthetic: boolean;
  readonly submitEmptyContinue?: (sessionId: string) => Promise<unknown>;
  readonly scrollConversation?: ((sessionId: string) => void) | undefined;
}

/** 继续动作结果。 */
export type ContinueActionOutcome =
  | 'send-continue-message'
  | 'submit-empty-continue'
  | 'host-retry'
  | 'in-flight'
  | 'skipped';

/**
 * 按当前事件窗口执行继续动作：text 发送「继续」用户消息，非 text 复用宿主继续或通过宿主路由提交空继续请求。
 * @param params - 会话绑定、宿主继续回调与失败序号信息。
 * @returns 实际执行的动作或跳过原因。
 */
export async function performContinueAction(
  params: PerformContinueActionParams,
): Promise<ContinueActionOutcome> {
  const { sessionId, binding, retry, failureSeq, synthetic } = params;
  if (binding?.session === undefined) return 'skipped';
  const entries = binding.eventSource?.getSnapshot().entries ?? [];
  const analysis = analyzeContinueState(entries);
  if (!analysis.hasMessages) return 'skipped';
  const scrollConversation = params.scrollConversation ?? scrollConversationToBottom;

  if (analysis.lastOutputIsText) {
    if (continueInFlight.has(sessionId)) return 'in-flight';
    continueInFlight.add(sessionId);
    const session = binding.session;
    let submission: ContinueSubmissionHandleLike | undefined;
    try {
      submission =
        typeof session.beginSubmission === 'function'
          ? session.beginSubmission({ mode: 'queue', text: CONTINUE_MESSAGE, attachments: [] })
          : undefined;
      const content = [{ type: 'text', text: CONTINUE_MESSAGE }];
      const result =
        submission === undefined
          ? await session.prompt(content, 'queue')
          : await session.prompt(content, 'queue', undefined, submission.requestId);
      if (!isRejectedPromptResult(result)) scrollConversation(sessionId);
    } catch (error) {
      submission?.abandon();
      throw error;
    } finally {
      continueInFlight.delete(sessionId);
    }
    return 'send-continue-message';
  }

  if (!synthetic && typeof retry === 'function') {
    retry(failureSeq);
    scrollConversation(sessionId);
    return 'host-retry';
  }

  if (continueInFlight.has(sessionId)) return 'in-flight';
  continueInFlight.add(sessionId);
  try {
    await (params.submitEmptyContinue ?? requestEmptyContinue)(sessionId);
  } finally {
    continueInFlight.delete(sessionId);
  }
  scrollConversation(sessionId);
  return 'submit-empty-continue';
}

/** 判断对象是否满足槽位注册表接口。 */
function isSlotsRegistryLike(value: unknown): value is SlotsRegistryLike {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.entries === 'function' && typeof record.subscribe === 'function';
}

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

/**
 * 定位并可逆包装 `conversation.composer.bar` 槽位中宿主内置输入框条目组件；
 * 停用时精确还原原组件引用并刷新槽位。
 */
export function installComposerBarPatch(
  slots: unknown,
  createWrapper: (original: unknown) => unknown,
  warn: (message: string) => void = warnContinueSession,
): () => void {
  if (!isSlotsRegistryLike(slots)) {
    warn('slots service unavailable; continue-session skipped');
    return () => undefined;
  }

  const patched = new Map<
    SlotEntryLike,
    { readonly original: unknown; readonly descriptor: PropertyDescriptor | undefined }
  >();
  let disposed = false;

  const bumpVersion = (): void => {
    if (typeof slots.register !== 'function') return;
    try {
      if (slots.entries(COMPOSER_BAR_SLOT).length === 0) return;
      const dispose = slots.register(
        { name: COMPOSER_BAR_SLOT, key: REFRESH_BUMP_KEY, priority: 999999 },
        NOOP_COMPONENT,
      );
      dispose();
    } catch {
      // 槽位未声明或版本已不可刷新时静默跳过。
    }
  };

  const patchCurrent = (): void => {
    if (disposed) return;
    let entries: readonly SlotEntryLike[];
    try {
      entries = slots.entries(COMPOSER_BAR_SLOT);
    } catch (error) {
      warn(`failed to read composer bar slot entries: ${String(error)}`);
      return;
    }

    let changed = false;
    for (const entry of entries) {
      if (entry?.module !== CONTINUE_SESSION_HOST_MODULE) continue;
      if (patched.has(entry)) continue;
      if (isWrappedComponent(entry.component)) continue;

      const descriptor = Object.getOwnPropertyDescriptor(entry, 'component');
      if (descriptor === undefined && !Object.isExtensible(entry)) {
        warn('composer bar slot entry is not extensible; continue-session skipped');
        continue;
      }
      if (
        descriptor !== undefined &&
        descriptor.configurable === false &&
        descriptor.writable !== true
      ) {
        warn('composer bar slot entry is not modifiable; continue-session skipped');
        continue;
      }

      const original = entry.component;
      const wrapped = createWrapper(original);
      if (isComponentReference(wrapped)) wrappedComponents.add(wrapped);
      try {
        Object.defineProperty(
          entry,
          'component',
          descriptor === undefined
            ? { value: wrapped, configurable: true, enumerable: true, writable: true }
            : { ...descriptor, value: wrapped },
        );
      } catch (error) {
        warn(`failed to patch composer bar slot entry: ${String(error)}`);
        continue;
      }
      patched.set(entry, { original, descriptor });
      changed = true;
    }

    if (changed) bumpVersion();
  };

  let unsubscribe: (() => void) | undefined;
  try {
    unsubscribe = slots.subscribe(COMPOSER_BAR_SLOT, patchCurrent);
  } catch (error) {
    warn(`failed to subscribe composer bar slot: ${String(error)}`);
  }
  patchCurrent();

  return () => {
    if (disposed) return;
    disposed = true;
    if (unsubscribe !== undefined) {
      try {
        unsubscribe();
      } catch (error) {
        warn(`failed to unsubscribe composer bar slot: ${String(error)}`);
      }
      unsubscribe = undefined;
    }

    let restored = false;
    for (const [entry, record] of patched) {
      try {
        if (record.descriptor === undefined) {
          Reflect.deleteProperty(entry, 'component');
        } else {
          Object.defineProperty(entry, 'component', record.descriptor);
        }
        restored = true;
      } catch (error) {
        warn(`failed to restore composer bar slot entry: ${String(error)}`);
      }
    }
    patched.clear();
    if (restored) bumpVersion();
  };
}

/** 包装组件接收的宿主 props 最小结构。 */
interface ComposerBarWrappedProps {
  readonly sessionId?: string | undefined;
  readonly useProjection: (key: string, selector?: (value: unknown) => unknown) => unknown;
  readonly retry?: ((failureSeq: number) => void) | undefined;
  readonly [key: string]: unknown;
}

/** 构造包装后的宿主输入框组件，注入继续投影与点击处理。 */
function createWrappedComposerBarComponent(
  ctx: Context,
  original: unknown,
): ComponentType<ComposerBarWrappedProps> {
  const Original = original as ComponentType<ComposerBarWrappedProps>;

  return memo(function ContinueSessionComposerBar(props: ComposerBarWrappedProps) {
    const sessions = readHostService<ContinueSessionsLike>(ctx, 'sessions');
    const sessionId = props.sessionId;
    const eventSource =
      sessionId === undefined ? undefined : sessions?.binding(sessionId)?.eventSource;
    const subscribe = useCallback(
      (listener: () => void) => eventSource?.subscribe(listener) ?? (() => undefined),
      [eventSource],
    );
    const getSnapshot = useCallback(
      () => eventSource?.getSnapshot() ?? EMPTY_EVENT_WINDOW,
      [eventSource],
    );
    const window = useSyncExternalStore(subscribe, getSnapshot);
    const hasMessages = useMemo(() => analyzeContinueState(window.entries).hasMessages, [window]);
    const originalRetry = props.retry;
    const syntheticAvailable =
      hasMessages && sessionId !== undefined && typeof originalRetry === 'function';

    const wrappedUseProjection = useCallback(
      (key: string, selector?: (value: unknown) => unknown) => {
        const raw = props.useProjection(key, selector);
        if (
          key === 'conversationContinuation' &&
          selector === undefined &&
          raw == null &&
          syntheticAvailable
        ) {
          return SYNTHETIC_CONTINUATION_SEQ;
        }
        return raw;
      },
      [props.useProjection, syntheticAvailable],
    );

    const wrappedRetry = useMemo(() => {
      if (typeof originalRetry !== 'function') return undefined;
      return (failureSeq: number) => {
        if (sessionId === undefined) return;
        const binding = sessions?.binding(sessionId);
        void performContinueAction({
          sessionId,
          binding,
          retry: originalRetry,
          failureSeq,
          synthetic: failureSeq === SYNTHETIC_CONTINUATION_SEQ,
        }).catch((error: unknown) => {
          warnContinueSession(`failed to continue session: ${String(error)}`);
        });
      };
    }, [originalRetry, sessionId, sessions]);

    return <Original {...props} useProjection={wrappedUseProjection} retry={wrappedRetry} />;
  });
}

/**
 * 挂载「快捷继续会话」能力，在开关关闭或子插件停用时完整还原宿主输入框。
 * @param ctx - 子插件上下文。
 */
export function installContinueSession(ctx: Context): void {
  const slots = readHostService<SlotsRegistryLike>(ctx, 'slots');
  ctx.effect(
    () =>
      installComposerBarPatch(slots, (original) =>
        createWrappedComposerBarComponent(ctx, original),
      ),
    'dsh-plugin-practical-tool-bundle: continue session',
  );
}
