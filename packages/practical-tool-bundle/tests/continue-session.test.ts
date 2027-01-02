// 快捷继续会话纯逻辑与槽位包装测试：事件窗口判定、宿主条目可逆包装与继续动作。
import { describe, expect, it, vi } from 'vitest';

import {
  analyzeContinueState,
  COMPOSER_BAR_SLOT,
  CONTINUE_MESSAGE,
  CONTINUE_SESSION_HOST_MODULE,
  type ContinueEventEntryLike,
  type ContinueSessionBindingLike,
  installComposerBarPatch,
  performContinueAction,
  requestEmptyContinue,
  type SlotEntryLike,
  type SlotsRegistryLike,
} from '../src/client/continue-session.tsx';
import { en, zh } from '../src/client/locales.ts';

/** 造一条事件窗口条目。 */
function eventEntry(
  event: Record<string, unknown> & { type: string; seq?: number },
): ContinueEventEntryLike {
  return {
    type: 'event',
    event: { seq: 0, time: 0, ...event },
  } as ContinueEventEntryLike;
}

/** 造一条助手消息事件。 */
function assistantEntry(content: readonly Record<string, unknown>[], seq = 1) {
  return eventEntry({ type: 'assistant/message', seq, data: { message: { content } } });
}

/** 造一条用户消息事件。 */
function userEntry(kind = 'user', seq = 0) {
  return eventEntry({ type: 'user/message', seq, data: { source: { kind }, content: [] } });
}

/** 造一个可控槽位注册表假表。 */
function makeSlotRegistry(initialEntries: SlotEntryLike[] = []) {
  let entries = [...initialEntries];
  const listeners = new Set<() => void>();
  const registerCalls: Array<{ name: string; key?: string; priority?: number }> = [];
  let disposeCalls = 0;

  const registry: SlotsRegistryLike = {
    entries(key) {
      return key === COMPOSER_BAR_SLOT ? entries : [];
    },
    subscribe(key, listener) {
      if (key === COMPOSER_BAR_SLOT) listeners.add(listener);
      return () => {
        if (key === COMPOSER_BAR_SLOT) listeners.delete(listener);
      };
    },
    register(options, _component) {
      registerCalls.push({
        name: options.name,
        ...(options.key === undefined ? {} : { key: options.key }),
        ...(options.priority === undefined ? {} : { priority: options.priority }),
      });
      return () => {
        disposeCalls += 1;
      };
    },
  };

  return {
    registry,
    emit(nextEntries: SlotEntryLike[]) {
      entries = nextEntries;
      for (const listener of [...listeners]) listener();
    },
    get registerCalls() {
      return registerCalls;
    },
    get disposeCalls() {
      return disposeCalls;
    },
    get listenerCount() {
      return listeners.size;
    },
  };
}

describe('快捷继续会话说明文案', () => {
  it('中英文说明只描述空闲有消息会话显示继续按钮', () => {
    expect(zh['experienceOptimization.continueSession.hint']).toBe(
      '有消息的会话空闲且输入为空时，将禁用的发送按钮变为继续按钮。',
    );
    expect(en['experienceOptimization.continueSession.hint']).toBe(
      'Shows a continue button for idle sessions with messages.',
    );
  });
});

describe('analyzeContinueState', () => {
  it('空事件窗口与仅注入消息时不算有消息', () => {
    expect(analyzeContinueState([])).toEqual({ hasMessages: false, lastOutputIsText: false });
    expect(
      analyzeContinueState([
        userEntry('agent-instructions'),
        eventEntry({ type: 'system/message', data: {} }),
      ]),
    ).toEqual({ hasMessages: false, lastOutputIsText: false });
  });

  it('最新用户输入后助手最后块是非空 text 时标记为 text', () => {
    expect(
      analyzeContinueState([
        userEntry(),
        assistantEntry([
          { type: 'reasoning', text: 'plan' },
          { type: 'text', text: '回答' },
        ]),
      ]),
    ).toEqual({ hasMessages: true, lastOutputIsText: true });
  });

  it('最后块为 reasoning、tool-call、空 text 或内容为空时不算 text', () => {
    const cases: Array<readonly Record<string, unknown>[]> = [
      [
        { type: 'text', text: '回答' },
        { type: 'reasoning', text: '再想' },
      ],
      [
        { type: 'text', text: '回答' },
        { type: 'tool-call', name: 'read' },
      ],
      [{ type: 'text', text: '   ' }],
      [],
    ];
    for (const content of cases) {
      expect(analyzeContinueState([userEntry(), assistantEntry(content)])).toEqual({
        hasMessages: true,
        lastOutputIsText: false,
      });
    }
  });

  it('最新模型尝试失败或最新用户输入后无助手输出时不算 text', () => {
    expect(
      analyzeContinueState([
        userEntry(),
        assistantEntry([{ type: 'text', text: '旧回答' }], 1),
        eventEntry({ type: 'assistant/attempt', seq: 2, data: {} }),
      ]),
    ).toEqual({ hasMessages: true, lastOutputIsText: false });

    expect(
      analyzeContinueState([
        assistantEntry([{ type: 'text', text: '旧回答' }], 1),
        userEntry('user', 2),
      ]),
    ).toEqual({ hasMessages: true, lastOutputIsText: false });
  });

  it('忽略瞬态条目与注入上下文边界', () => {
    expect(
      analyzeContinueState([
        userEntry(),
        assistantEntry([{ type: 'text', text: '回答' }], 1),
        userEntry('agent-instructions', 2),
        {
          type: 'transient',
          event: { type: 'assistant/live-chunk', seq: 3, time: 0 },
        } as ContinueEventEntryLike,
      ]),
    ).toEqual({ hasMessages: true, lastOutputIsText: true });
  });
});

describe('installComposerBarPatch', () => {
  it('只包装宿主会话模块的输入框条目并在停用时精确还原', () => {
    const hostEntry: SlotEntryLike = {
      module: CONTINUE_SESSION_HOST_MODULE,
      component: function InputBar() {
        return null;
      },
    };
    const otherEntry: SlotEntryLike = {
      module: '@example/other-plugin',
      component: function Other() {
        return null;
      },
    };
    const host = makeSlotRegistry([hostEntry, otherEntry]);
    const replacements: unknown[] = [];
    const warn = () => undefined;

    const dispose = installComposerBarPatch(
      host.registry,
      (original) => {
        const wrapped = function Wrapped() {
          return original;
        };
        replacements.push(wrapped);
        return wrapped;
      },
      warn,
    );

    expect(replacements).toHaveLength(1);
    expect(hostEntry.component).toBe(replacements[0]);
    expect(otherEntry.component).not.toBe(replacements[0]);
    expect(host.registerCalls).toEqual([
      { name: COMPOSER_BAR_SLOT, key: expect.any(String), priority: 999999 },
    ]);
    expect(host.disposeCalls).toBe(1);

    dispose();
    expect(hostEntry.component).not.toBe(replacements[0]);
    expect(host.listenerCount).toBe(0);
    expect(host.disposeCalls).toBe(2);
    dispose();
    expect(host.disposeCalls).toBe(2);
  });

  it('跳过不可修改条目并发出告警，不重复包装已包装组件', () => {
    const locked: SlotEntryLike = {
      module: CONTINUE_SESSION_HOST_MODULE,
      component: function Locked() {
        return null;
      },
    };
    Object.freeze(locked);
    const wraps: unknown[] = [];
    const warnings: string[] = [];
    const host = makeSlotRegistry([locked]);

    const dispose = installComposerBarPatch(
      host.registry,
      (original) => {
        wraps.push(original);
        return function Wrapped() {
          return original;
        };
      },
      (message) => warnings.push(message),
    );

    expect(wraps).toHaveLength(0);
    expect(warnings.length).toBeGreaterThan(0);
    expect(host.registerCalls).toHaveLength(0);
    dispose();
  });

  it('槽位注册表不可用时告警并返回空卸载函数', () => {
    const warnings: string[] = [];
    const dispose = installComposerBarPatch(
      undefined,
      (original) => original,
      (message) => warnings.push(message),
    );
    expect(warnings.length).toBe(1);
    expect(() => dispose()).not.toThrow();
  });

  it('槽位变化后包装新条目且同一组件只包装一次', () => {
    const wraps: unknown[] = [];
    const warn = () => undefined;
    const host = makeSlotRegistry([]);
    const dispose = installComposerBarPatch(
      host.registry,
      (original) => {
        const wrapped = function Wrapped() {
          return original;
        };
        wraps.push(wrapped);
        return wrapped;
      },
      warn,
    );
    expect(wraps).toHaveLength(0);

    const entry: SlotEntryLike = {
      module: CONTINUE_SESSION_HOST_MODULE,
      component: function InputBar() {
        return null;
      },
    };
    host.emit([entry]);

    expect(wraps).toHaveLength(1);
    expect(entry.component).toBe(wraps[0]);
    host.emit([entry]);
    expect(wraps).toHaveLength(1);
    dispose();
  });

  it('重复安装不重复包装且卸载互不破坏已还原条目', () => {
    const original = function InputBar() {
      return null;
    };
    const entry: SlotEntryLike = {
      module: CONTINUE_SESSION_HOST_MODULE,
      component: original,
    };
    const host = makeSlotRegistry([entry]);
    const wraps: unknown[] = [];
    const createWrapper = (component: unknown) => {
      const wrapped = function Wrapped() {
        return component;
      };
      wraps.push(wrapped);
      return wrapped;
    };
    const first = installComposerBarPatch(host.registry, createWrapper, () => undefined);
    const second = installComposerBarPatch(host.registry, createWrapper, () => undefined);

    expect(wraps).toHaveLength(1);
    expect(entry.component).toBe(wraps[0]);

    second();
    expect(entry.component).toBe(wraps[0]);
    first();
    expect(entry.component).toBe(original);
  });
});

/** 造一个带事件窗口、假 prompt 与可选本地提交回执的会话绑定。 */
function makeBinding(
  entries: readonly ContinueEventEntryLike[],
  options: { readonly beginSubmission?: boolean } = {},
): {
  binding: ContinueSessionBindingLike & {
    session: {
      prompt: ReturnType<typeof vi.fn>;
      beginSubmission?: ReturnType<typeof vi.fn>;
    };
  };
  prompt: ReturnType<typeof vi.fn>;
  beginSubmission: ReturnType<typeof vi.fn>;
  abandon: ReturnType<typeof vi.fn>;
} {
  const prompt = vi.fn(async () => ({ ok: true }));
  const abandon = vi.fn();
  const beginSubmission = vi.fn(() => ({ requestId: 'request-1', abandon }));
  const binding = {
    eventSource: {
      getSnapshot: () => ({ entries }),
      subscribe: () => () => undefined,
    },
    session: {
      prompt,
      ...(options.beginSubmission === false ? {} : { beginSubmission }),
    },
  };
  return { binding, prompt, beginSubmission, abandon };
}

/** 造一个手动结算的 Promise。 */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('performContinueAction', () => {
  it('最后模型输出为 text 时通过本地提交回执发送 continue 用户消息并滚动到底部', async () => {
    const { binding, prompt, beginSubmission } = makeBinding([
      userEntry(),
      assistantEntry([{ type: 'text', text: '回答' }]),
    ]);
    const retry = vi.fn();
    const scrollConversation = vi.fn();

    const outcome = await performContinueAction({
      sessionId: 'session-text',
      binding,
      retry,
      failureSeq: 5,
      synthetic: false,
      scrollConversation,
    });

    expect(CONTINUE_MESSAGE).toBe('continue');
    expect(outcome).toBe('send-continue-message');
    expect(beginSubmission).toHaveBeenCalledWith({
      mode: 'queue',
      text: 'continue',
      attachments: [],
    });
    expect(prompt).toHaveBeenCalledWith(
      [{ type: 'text', text: 'continue' }],
      'queue',
      undefined,
      'request-1',
    );
    expect(retry).not.toHaveBeenCalled();
    expect(scrollConversation).toHaveBeenCalledWith('session-text');
  });

  it('文本继续缺少本地提交接口时直接发送并滚动到底部', async () => {
    const { binding, prompt } = makeBinding(
      [userEntry(), assistantEntry([{ type: 'text', text: '回答' }])],
      { beginSubmission: false },
    );
    const scrollConversation = vi.fn();

    await performContinueAction({
      sessionId: 'session-text-fallback',
      binding,
      failureSeq: 5,
      synthetic: false,
      scrollConversation,
    });

    expect(prompt).toHaveBeenCalledWith([{ type: 'text', text: 'continue' }], 'queue');
    expect(scrollConversation).toHaveBeenCalledWith('session-text-fallback');
  });

  it('文本继续发送异常时释放本地提交回执且不滚动', async () => {
    const { binding, prompt, abandon } = makeBinding([
      userEntry(),
      assistantEntry([{ type: 'text', text: '回答' }]),
    ]);
    prompt.mockRejectedValueOnce(new Error('network'));
    const scrollConversation = vi.fn();

    await expect(
      performContinueAction({
        sessionId: 'session-text-error',
        binding,
        failureSeq: 5,
        synthetic: false,
        scrollConversation,
      }),
    ).rejects.toThrow('network');

    expect(abandon).toHaveBeenCalledTimes(1);
    expect(scrollConversation).not.toHaveBeenCalled();
  });

  it('最后输出非 text 且为合成判定时通过宿主路由提交空继续请求', async () => {
    const { binding, prompt } = makeBinding([
      userEntry(),
      assistantEntry([
        { type: 'text', text: '回答' },
        { type: 'tool-call', name: 'read' },
      ]),
    ]);
    const retry = vi.fn();
    const submitEmptyContinue = vi.fn(async () => undefined);
    const scrollConversation = vi.fn();

    const outcome = await performContinueAction({
      sessionId: 'session-empty',
      binding,
      retry,
      failureSeq: -1,
      synthetic: true,
      submitEmptyContinue,
      scrollConversation,
    });

    expect(outcome).toBe('submit-empty-continue');
    expect(submitEmptyContinue).toHaveBeenCalledWith('session-empty');
    expect(prompt).not.toHaveBeenCalled();
    expect(retry).not.toHaveBeenCalled();
    expect(scrollConversation).toHaveBeenCalledWith('session-empty');
  });

  it('空继续请求失败时释放防重状态并在结算后允许重试', async () => {
    const { binding } = makeBinding([
      userEntry(),
      assistantEntry([{ type: 'tool-call', name: 'read' }]),
    ]);
    const submitEmptyContinue = vi
      .fn<(sessionId: string) => Promise<unknown>>()
      .mockRejectedValueOnce(new Error('route failed'))
      .mockResolvedValue({ ok: true });
    const scrollConversation = vi.fn();

    await expect(
      performContinueAction({
        sessionId: 'session-route-retry',
        binding,
        failureSeq: -1,
        synthetic: true,
        submitEmptyContinue,
        scrollConversation,
      }),
    ).rejects.toThrow('route failed');
    expect(scrollConversation).not.toHaveBeenCalled();
    expect(
      await performContinueAction({
        sessionId: 'session-route-retry',
        binding,
        failureSeq: -1,
        synthetic: true,
        submitEmptyContinue,
        scrollConversation,
      }),
    ).toBe('submit-empty-continue');
    expect(submitEmptyContinue).toHaveBeenCalledTimes(2);
    expect(scrollConversation).toHaveBeenCalledTimes(1);
    expect(scrollConversation).toHaveBeenCalledWith('session-route-retry');
  });

  it('非 text 且宿主给出真实失败序号时沿用宿主继续', async () => {
    const { binding, prompt } = makeBinding([
      userEntry(),
      eventEntry({ type: 'assistant/attempt', seq: 2, data: {} }),
    ]);
    const retry = vi.fn();
    const scrollConversation = vi.fn();

    const outcome = await performContinueAction({
      sessionId: 'session-host-retry',
      binding,
      retry,
      failureSeq: 9,
      synthetic: false,
      scrollConversation,
    });

    expect(outcome).toBe('host-retry');
    expect(retry).toHaveBeenCalledWith(9);
    expect(prompt).not.toHaveBeenCalled();
    expect(scrollConversation).toHaveBeenCalledWith('session-host-retry');
  });

  it('继续请求在途时拒绝重复提交并在结算后释放', async () => {
    const { binding, prompt } = makeBinding([
      userEntry(),
      assistantEntry([{ type: 'text', text: '回答' }]),
    ]);
    const gate = deferred<{ ok: boolean }>();
    prompt.mockReturnValueOnce(gate.promise);

    const first = performContinueAction({
      sessionId: 'session-in-flight',
      binding,
      failureSeq: -1,
      synthetic: true,
    });
    const second = await performContinueAction({
      sessionId: 'session-in-flight',
      binding,
      failureSeq: -1,
      synthetic: true,
    });
    expect(second).toBe('in-flight');
    expect(prompt).toHaveBeenCalledTimes(1);

    gate.resolve({ ok: true });
    expect(await first).toBe('send-continue-message');

    const third = await performContinueAction({
      sessionId: 'session-in-flight',
      binding,
      failureSeq: -1,
      synthetic: true,
    });
    expect(third).toBe('send-continue-message');
    expect(prompt).toHaveBeenCalledTimes(2);
  });

  it('请求异常时释放防重状态，空事件窗口跳过动作', async () => {
    const { binding, prompt } = makeBinding([
      userEntry(),
      assistantEntry([{ type: 'text', text: '回答' }]),
    ]);
    prompt.mockRejectedValueOnce(new Error('network'));
    const scrollConversation = vi.fn();
    await expect(
      performContinueAction({
        sessionId: 'session-failed',
        binding,
        failureSeq: -1,
        synthetic: true,
        scrollConversation,
      }),
    ).rejects.toThrow('network');
    expect(scrollConversation).not.toHaveBeenCalled();
    expect(
      await performContinueAction({
        sessionId: 'session-failed',
        binding,
        failureSeq: -1,
        synthetic: true,
        scrollConversation,
      }),
    ).toBe('send-continue-message');
    expect(scrollConversation).toHaveBeenCalledWith('session-failed');

    const empty = makeBinding([]);
    expect(
      await performContinueAction({
        sessionId: 'session-empty-window',
        binding: empty.binding,
        failureSeq: -1,
        synthetic: true,
        scrollConversation,
      }),
    ).toBe('skipped');
    expect(empty.prompt).not.toHaveBeenCalled();
    expect(scrollConversation).toHaveBeenCalledTimes(1);
  });
});

describe('requestEmptyContinue', () => {
  it('向宿主继续路由提交 sessionId 并接受成功回答', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true })));
    await requestEmptyContinue('session-route', fetchImpl as unknown as typeof fetch);

    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/dsh-practical-tools/continue-session',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        body: JSON.stringify({ sessionId: 'session-route' }),
      }),
    );
  });

  it('非成功回答抛出宿主消息或状态码文案', async () => {
    const structured = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: false, message: 'session is busy' }), { status: 409 }),
    );
    await expect(
      requestEmptyContinue('session-busy', structured as unknown as typeof fetch),
    ).rejects.toThrow('session is busy');

    const plain = vi.fn(async () => new Response('not json', { status: 500 }));
    await expect(
      requestEmptyContinue('session-failed', plain as unknown as typeof fetch),
    ).rejects.toThrow('continue request failed (HTTP 500)');
  });
});
