// 工具变更协调器测试：同轮事件微任务合批、自写入屏蔽、异常恢复、释放订阅与多宿主隔离。
import { describe, expect, it } from 'vitest';

import {
  bindToolsChangeHost,
  notifyShellToolsChanged,
  readToolsChangeProbe,
  registerShellShadowHandler,
  releaseScopedShellShadow,
  resetToolsChangeProbe,
  subscribeToolsChange,
  suppressToolsChange,
  type ToolsChangeEventHost,
} from '../src/tool-change-coordinator.ts';

/** 构造只保留 `agents` 与 `tools/change` 监听的宿主模拟。 */
function makeHost(): ToolsChangeEventHost & { emit(event: string): void } {
  const listeners = new Set<(...args: never[]) => unknown>();
  return {
    agents: {},
    on(event: string, listener: (...args: never[]) => unknown) {
      if (event !== 'tools/change') return () => undefined;
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit(event) {
      if (event !== 'tools/change') return;
      for (const listener of [...listeners]) listener();
    },
  };
}

/** 等待微任务刷新完成。 */
async function flushMicrotask(): Promise<void> {
  await Promise.resolve();
}

describe('subscribeToolsChange', () => {
  it('同一轮同步发出多次事件时只在微任务刷新回调一次', async () => {
    const host = makeHost();
    let calls = 0;
    const off = subscribeToolsChange(host, () => {
      calls += 1;
    });

    host.emit('tools/change');
    host.emit('tools/change');
    host.emit('tools/change');
    expect(calls).toBe(0);

    await flushMicrotask();
    expect(calls).toBe(1);

    host.emit('tools/change');
    await flushMicrotask();
    expect(calls).toBe(2);
    off();
  });

  it('多个订阅共享同一次合批刷新，释放后只保留其余订阅', async () => {
    const host = makeHost();
    const calls: string[] = [];
    const offA = subscribeToolsChange(host, () => calls.push('a'));
    subscribeToolsChange(host, () => calls.push('b'));

    host.emit('tools/change');
    host.emit('tools/change');
    await flushMicrotask();
    expect(calls).toEqual(['a', 'b']);

    offA();
    host.emit('tools/change');
    await flushMicrotask();
    expect(calls).toEqual(['a', 'b', 'b']);
  });

  it('释放全部订阅后不再回调，待执行微任务为空转', async () => {
    const host = makeHost();
    let calls = 0;
    const off = subscribeToolsChange(host, () => {
      calls += 1;
    });
    host.emit('tools/change');
    off();
    await flushMicrotask();
    expect(calls).toBe(0);
  });
});

describe('suppressToolsChange', () => {
  it('屏蔽区间内同步发出的工具变更事件不触发刷新', async () => {
    const host = makeHost();
    let calls = 0;
    subscribeToolsChange(host, () => {
      calls += 1;
    });

    suppressToolsChange(host, () => {
      host.emit('tools/change');
      suppressToolsChange(host, () => host.emit('tools/change'));
    });
    await flushMicrotask();
    expect(calls).toBe(0);

    host.emit('tools/change');
    await flushMicrotask();
    expect(calls).toBe(1);
  });

  it('屏蔽区间抛出异常后深度恢复，后续外部事件仍能刷新', async () => {
    const host = makeHost();
    let calls = 0;
    subscribeToolsChange(host, () => {
      calls += 1;
    });

    expect(() =>
      suppressToolsChange(host, () => {
        host.emit('tools/change');
        throw new Error('write failed');
      }),
    ).toThrow('write failed');
    await flushMicrotask();
    expect(calls).toBe(0);

    host.emit('tools/change');
    await flushMicrotask();
    expect(calls).toBe(1);
  });

  it('返回被包裹操作的返回值', () => {
    const host = makeHost();
    expect(suppressToolsChange(host, () => 42)).toBe(42);
  });
});

describe('多宿主隔离', () => {
  it('不同宿主实例的订阅、合批与屏蔽深度互不影响', async () => {
    const hostA = makeHost();
    const hostB = makeHost();
    const callsA: number[] = [];
    const callsB: number[] = [];
    subscribeToolsChange(hostA, () => callsA.push(1));
    subscribeToolsChange(hostB, () => callsB.push(2));

    suppressToolsChange(hostA, () => {
      hostA.emit('tools/change');
      hostB.emit('tools/change');
    });
    await flushMicrotask();
    expect(callsA).toEqual([]);
    expect(callsB).toEqual([2]);

    hostA.emit('tools/change');
    await flushMicrotask();
    expect(callsA).toEqual([1]);
    expect(callsB).toEqual([2]);
  });
});

describe('单一 shell 影子处理器', () => {
  it('通知与单项释放路由到已登记处理器，注销后不再回调', () => {
    const host = makeHost();
    const synced: Array<object | undefined> = [];
    const released: Array<[object, string]> = [];
    const off = registerShellShadowHandler(host, {
      onSync: (agent) => synced.push(agent),
      onReleaseTool: (agent, toolName) => released.push([agent, toolName]),
    });
    const agent = { id: 'agent-1' };
    const other = { id: 'agent-2' };

    notifyShellToolsChanged(host, agent);
    notifyShellToolsChanged(host);
    releaseScopedShellShadow(host, agent, 'bash');
    expect(synced).toEqual([agent, undefined]);
    expect(released).toEqual([[agent, 'bash']]);

    off();
    notifyShellToolsChanged(host, other);
    releaseScopedShellShadow(host, other, 'pwsh');
    expect(synced).toEqual([agent, undefined]);
    expect(released).toEqual([[agent, 'bash']]);
  });

  it('仅提供部分回调时其余通知静默跳过，与其他工具变更订阅并存', async () => {
    const host = makeHost();
    const synced: Array<object | undefined> = [];
    const calls: string[] = [];
    subscribeToolsChange(host, () => calls.push('jobBackgroundWait'), 'jobBackgroundWait');
    const off = registerShellShadowHandler(host, {
      onSync: (agent) => synced.push(agent),
    });

    expect(() => releaseScopedShellShadow(host, { id: 'agent-1' }, 'bash')).not.toThrow();
    host.emit('tools/change');
    await flushMicrotask();
    expect(calls).toEqual(['jobBackgroundWait']);

    notifyShellToolsChanged(host, { id: 'agent-1' });
    expect(synced).toHaveLength(1);
    off();
  });
});

describe('工具变更探针', () => {
  it('记录事件、屏蔽、批次、监听调用与每能力同步次数', async () => {
    const host = makeHost();
    subscribeToolsChange(host, () => undefined, 'slimToolSchema');
    subscribeToolsChange(host, () => undefined, 'jobBackgroundWait');
    host.emit('tools/change');
    host.emit('tools/change');
    await flushMicrotask();

    const snapshot = readToolsChangeProbe(host.agents);
    expect(snapshot).toMatchObject({
      activeListeners: 2,
      toolsChangeEvents: 2,
      suppressedEvents: 0,
      batchesScheduled: 1,
      batchesFlushed: 1,
      listenerRuns: 2,
      maxListenersPerBatch: 2,
      errors: 0,
      syncs: { slimToolSchema: 1, jobBackgroundWait: 1 },
    });
    expect(snapshot?.flushDurationMaxMs).toBeGreaterThanOrEqual(0);
    expect(snapshot?.syncDurationMaxMs).toBeGreaterThanOrEqual(0);
    expect(typeof snapshot?.lastFlushAt).toBe('number');

    suppressToolsChange(host, () => host.emit('tools/change'));
    await flushMicrotask();
    expect(readToolsChangeProbe(host.agents)).toMatchObject({
      toolsChangeEvents: 3,
      suppressedEvents: 1,
      batchesScheduled: 1,
      batchesFlushed: 1,
    });

    const reset = resetToolsChangeProbe(host.agents);
    expect(reset).toMatchObject({
      activeListeners: 2,
      toolsChangeEvents: 0,
      suppressedEvents: 0,
      batchesScheduled: 0,
      batchesFlushed: 0,
      listenerRuns: 0,
      lastFlushAt: null,
      syncs: {},
      features: {},
    });
  });

  it('不同宿主的探针互不串扰，未创建状态时返回 null', () => {
    const hostA = makeHost();
    const hostB = makeHost();
    expect(readToolsChangeProbe(hostA.agents)).toBeNull();
    subscribeToolsChange(hostA, () => undefined, 'slimToolSchema');
    subscribeToolsChange(hostB, () => undefined, 'slimToolSchema');
    hostA.emit('tools/change');
    const probeA = readToolsChangeProbe(hostA.agents);
    const probeB = readToolsChangeProbe(hostB.agents);
    expect(probeA?.toolsChangeEvents).toBe(1);
    expect(probeB?.toolsChangeEvents).toBe(0);
  });
});

describe('可追踪服务代理身份', () => {
  it('同一 agents 服务经不同 Cordis 代理访问时共享协调与探针状态', async () => {
    const base = {};
    const proxyOf = () =>
      new Proxy(base, {
        get(target, prop, receiver) {
          if (prop === Symbol.for('cordis.original')) return target;
          return Reflect.get(target, prop, receiver);
        },
      });
    const listeners = new Set<(...args: never[]) => unknown>();
    const host = (agents: object) =>
      ({
        agents,
        on(event: string, listener: (...args: never[]) => unknown) {
          if (event !== 'tools/change') return () => undefined;
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      }) as ToolsChangeEventHost;
    const hostA = host(proxyOf());
    const hostB = host(proxyOf());
    const calls: string[] = [];
    subscribeToolsChange(hostA, () => calls.push('a'), 'slimToolSchema');
    subscribeToolsChange(hostB, () => calls.push('b'), 'jobBackgroundWait');
    const emit = () => {
      for (const listener of [...listeners]) listener();
    };
    suppressToolsChange(hostA, () => emit());
    await flushMicrotask();
    expect(calls).toEqual([]);
    emit();
    await flushMicrotask();
    expect(calls).toEqual(['a', 'b']);
    const snapshot = readToolsChangeProbe(proxyOf());
    expect(snapshot?.toolsChangeEvents).toBe(2);
    expect(snapshot?.suppressedEvents).toBe(1);
    expect(snapshot?.activeListeners).toBe(2);
    expect(resetToolsChangeProbe(proxyOf())?.toolsChangeEvents).toBe(0);
  });
});

describe('根行宿主监听绑定', () => {
  it('能力订阅释放后宿主监听仍在，绑定释放后移交给剩余订阅方', async () => {
    let registrations = 0;
    const listeners = new Set<(...args: never[]) => unknown>();
    const host = {
      agents: {},
      on(event: string, listener: (...args: never[]) => unknown) {
        if (event !== 'tools/change') return () => undefined;
        registrations += 1;
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } as unknown as ToolsChangeEventHost;
    const emit = () => {
      for (const listener of [...listeners]) listener();
    };
    const unbind = bindToolsChangeHost(host);
    expect(registrations).toBe(1);
    const calls: string[] = [];
    const offA = subscribeToolsChange(host, () => calls.push('a'));
    const offB = subscribeToolsChange(host, () => calls.push('b'));
    expect(registrations).toBe(1);
    offA();
    offB();
    expect(registrations).toBe(1);
    const offC = subscribeToolsChange(host, () => calls.push('c'));
    expect(registrations).toBe(1);
    emit();
    await flushMicrotask();
    expect(calls).toEqual(['c']);
    unbind();
    expect(registrations).toBe(2);
    expect(listeners.size).toBe(1);
    offC();
    expect(listeners.size).toBe(0);
    const offD = subscribeToolsChange(host, () => calls.push('d'));
    expect(registrations).toBe(3);
    emit();
    await flushMicrotask();
    expect(calls).toEqual(['c', 'd']);
    offD();
  });

  it('承载监听的行上下文卸载后，其他行仍收到事件；卸载中的上下文被跳过', async () => {
    const agents = {};
    const listeners = new Set<(...args: never[]) => unknown>();
    /** 构造共享 agents 的行上下文，卸载时自动移除自身监听。 */
    const makeRow = () => {
      const own = new Set<(...args: never[]) => unknown>();
      let active = true;
      return {
        host: {
          agents,
          on(_event: string, listener: (...args: never[]) => unknown) {
            if (!active) throw new Error('inactive context');
            own.add(listener);
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        } as ToolsChangeEventHost,
        unload() {
          active = false;
          for (const listener of own) listeners.delete(listener);
        },
      };
    };
    const [first, second, third] = [makeRow(), makeRow(), makeRow()];
    const calls: string[] = [];
    const offFirst = subscribeToolsChange(first.host, () => calls.push('first'));
    const offSecond = subscribeToolsChange(second.host, () => calls.push('second'));
    const offThird = subscribeToolsChange(third.host, () => calls.push('third'));

    second.unload();
    first.unload();
    offFirst();
    offSecond();
    expect(listeners.size).toBe(1);
    for (const listener of [...listeners]) listener();
    await flushMicrotask();
    expect(calls).toEqual(['third']);
    offThird();
    expect(listeners.size).toBe(0);
  });
});
