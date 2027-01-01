// 快捷继续会话纯逻辑与槽位包装测试：事件窗口判定、宿主条目可逆包装与继续动作。
import { describe, expect, it } from 'vitest';

import {
  analyzeContinueState,
  COMPOSER_BAR_SLOT,
  CONTINUE_SESSION_HOST_MODULE,
  type ContinueEventEntryLike,
  installComposerBarPatch,
  type SlotEntryLike,
  type SlotsRegistryLike,
} from '../src/client/continue-session.tsx';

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
});
