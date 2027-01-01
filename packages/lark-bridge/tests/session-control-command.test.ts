// 会话接管命令测试：单命令注册、可用性门控、toggle 执行、反馈与宿主服务缺席降级。
import { describe, expect, it, vi } from 'vitest';

import type { ApiResult } from '../src/client/api.ts';
import {
  type CommandContributionLike,
  type CommandUiLike,
  installSessionManageCommand,
  type SessionCommandDeps,
} from '../src/client/lark-super-agent/session-command.ts';
import type { SessionControlSnapshot } from '../src/client/lark-super-agent/session-ui-logic.ts';
import type { SessionControlResult } from '../src/lark-super-agent/session-control-contract.ts';

const SNAPSHOT: SessionControlSnapshot = {
  active: true,
  loaded: true,
  available: true,
  tasks: [{ id: 'task-1', title: '任务一', sessionId: 'worker' }],
  dispatchSessionId: 'dispatch',
};

function fakeController(snapshot: SessionControlSnapshot = SNAPSHOT) {
  let current = snapshot;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => current,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refresh: vi.fn(async () => undefined),
    applyActionResult: vi.fn(),
    set(next: SessionControlSnapshot) {
      current = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

function makeCommandUi() {
  const contributions = new Map<string, CommandContributionLike>();
  const commandUi: CommandUiLike = {
    register(contribution) {
      contributions.set(contribution.name, contribution);
      return () => contributions.delete(contribution.name);
    },
  };
  return { commandUi, contributions };
}

function setup(deps: Partial<SessionCommandDeps> = {}) {
  const { commandUi, contributions } = makeCommandUi();
  const controller = fakeController();
  const notify = vi.fn();
  const request = vi.fn(
    async (_request: {
      sessionId: string;
      action: string;
    }): Promise<ApiResult<SessionControlResult>> => ({
      ok: true,
      data: {
        sessionId: 'worker',
        action: _request.action === 'toggle' ? 'release' : 'takeover',
        taskId: 'task-1',
        title: '任务一',
      },
    }),
  );
  const t = (key: string) => key;
  const workspaces = {
    list: {
      getSnapshot: () => ({ archivedSessionIds: ['archived'] }),
      subscribe: () => () => undefined,
    },
  };
  const dispose = installSessionManageCommand({
    commandUi,
    controller: controller as never,
    t: t as never,
    workspaces,
    notify,
    request,
    ...deps,
  });
  return { contributions, controller, notify, request, dispose };
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 6; index += 1) await Promise.resolve();
}

describe('会话接管命令', () => {
  it('注册单个 manage 动作命令，文案读取本地化键', () => {
    const { contributions, dispose } = setup();
    expect([...contributions.keys()]).toEqual(['manage']);
    const contribution = contributions.get('manage');
    expect(contribution?.name).toBe('manage');
    expect(contribution?.label?.()).toBe('session.command.label');
    expect(contribution?.description?.()).toBe('session.command.description');
    expect(contribution?.ui.kind).toBe('action');
    dispose();
    expect(contributions.size).toBe(0);
  });

  it('按行启用、台账可用、调度会话与归档集合判定命令可见性', () => {
    const { contributions, controller } = setup();
    const available = contributions.get('manage')?.available;
    expect(available?.({ sessionId: 'worker' })).toBe(true);
    expect(available?.({ sessionId: 'dispatch' })).toBe(false);
    expect(available?.({ sessionId: 'archived' })).toBe(false);
    controller.set({ ...SNAPSHOT, active: false });
    expect(available?.({ sessionId: 'worker' })).toBe(false);
    controller.set({ ...SNAPSHOT, available: false });
    expect(available?.({ sessionId: 'worker' })).toBe(false);
  });

  it('执行 toggle，成功后更新状态、刷新并显示取消接管成功反馈', async () => {
    const { contributions, controller, request, notify } = setup();
    const contribution = contributions.get('manage');
    if (contribution?.ui.kind !== 'action') throw new Error('missing action command');
    contribution.ui.run({ sessionId: 'worker' });
    await flushMicrotasks();

    expect(request).toHaveBeenCalledWith({ sessionId: 'worker', action: 'toggle' });
    expect(controller.applyActionResult).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'release', sessionId: 'worker' }),
    );
    expect(controller.refresh).toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('session.release.done', true);
  });

  it('执行失败时显示本地化错误且不刷新本地状态', async () => {
    const request = vi.fn(
      async (): Promise<ApiResult<SessionControlResult>> => ({
        ok: false,
        error: { code: 'not-managed', message: 'missing' },
      }),
    );
    const { contributions, controller, notify } = setup({ request });
    const contribution = contributions.get('manage');
    if (contribution?.ui.kind !== 'action') throw new Error('missing action command');
    contribution.ui.run({ sessionId: 'worker' });
    await flushMicrotasks();

    expect(controller.applyActionResult).not.toHaveBeenCalled();
    expect(controller.refresh).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('session.error.notManaged', false);
  });

  it('commandUi 缺席时返回空清理函数，workspaces 缺席时仍可用', () => {
    const controller = fakeController();
    const dispose = installSessionManageCommand({
      controller: controller as never,
      t: ((key: string) => key) as never,
    });
    expect(() => dispose()).not.toThrow();

    const { commandUi } = makeCommandUi();
    const installed = installSessionManageCommand({
      commandUi,
      controller: controller as never,
      t: ((key: string) => key) as never,
    });
    expect(typeof installed).toBe('function');
    installed();
  });
});
