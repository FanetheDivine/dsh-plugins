// 会话接管菜单测试：目标注册、状态文案、可用性判定、动作执行与宿主服务缺席降级。
import { describe, expect, it, vi } from 'vitest';

import type { ApiResult } from '../src/client/api.ts';
import {
  type ContextMenusLike,
  installSessionControlMenus,
  SESSION_CONTROL_MENU_ID,
  SESSION_HEADER_MENU_ORDER,
  SESSION_MENU_ACTION_ID,
  SESSION_MENU_ORDER,
  type SessionMenuActionLike,
  type SessionMenuDeps,
  type WorkspacesLike,
} from '../src/client/lark-super-agent/session-menu.ts';
import type { SessionControlSnapshot } from '../src/client/lark-super-agent/session-ui-logic.ts';
import type { SessionControlResult } from '../src/lark-super-agent/session-control-contract.ts';

const SNAPSHOT: SessionControlSnapshot = {
  active: true,
  loaded: true,
  available: true,
  tasks: [{ id: 'task-1', title: '任务一', sessionId: 'worker' }],
  dispatchSessionId: 'dispatch',
};

function snapshotStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next: T) {
      value = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

function fakeController(snapshot: SessionControlSnapshot = SNAPSHOT) {
  const store = snapshotStore(snapshot);
  return {
    store,
    getSnapshot: store.getSnapshot,
    subscribe: store.subscribe,
    refresh: vi.fn(async () => undefined),
    applyActionResult: vi.fn(),
  };
}

function setup(deps: Partial<SessionMenuDeps> = {}, options: { withWorkspaces?: boolean } = {}) {
  const registered = new Map<
    string,
    {
      id: string;
      target: 'session' | 'sessionHeader';
      order: number;
      observe?: (target: {
        sessionId: string;
        displayTitle?: string;
      }) => readonly { subscribe(listener: () => void): () => void }[];
      resolve: (target: {
        sessionId: string;
        displayTitle?: string;
      }) => readonly SessionMenuActionLike[];
    }
  >();
  const notify = vi.fn();
  const contextMenus: ContextMenusLike = {
    register(contribution) {
      const key = `${contribution.target}:${contribution.id}`;
      registered.set(key, contribution as never);
      return () => registered.delete(key);
    },
    notify,
  };
  const controller = fakeController();
  const request = vi.fn(
    async (_request: {
      sessionId: string;
      action: string;
    }): Promise<ApiResult<SessionControlResult>> => ({
      ok: true,
      data: {
        sessionId: 'worker',
        action: _request.action === 'release' ? 'release' : 'takeover',
        taskId: 'task-2',
        title: '新任务',
      },
    }),
  );
  const t = (key: string) => key;
  const workspaces: WorkspacesLike = { list: snapshotStore({ archivedSessionIds: ['archived'] }) };
  const dispose = installSessionControlMenus({
    contextMenus,
    controller: controller as never,
    t: t as never,
    request,
    ...(options.withWorkspaces === false ? {} : { workspaces }),
    ...deps,
  });
  return { registered, notify, controller, request, workspaces, dispose };
}

describe('会话接管菜单', () => {
  it('向 session 与 sessionHeader 注册同一个动作并按排序值放置', () => {
    const { registered, dispose, controller, workspaces } = setup();
    expect([...registered.keys()].sort()).toEqual([
      `session:${SESSION_CONTROL_MENU_ID}`,
      `sessionHeader:${SESSION_CONTROL_MENU_ID}`,
    ]);
    const row = registered.get(`session:${SESSION_CONTROL_MENU_ID}`);
    const header = registered.get(`sessionHeader:${SESSION_CONTROL_MENU_ID}`);
    expect(row?.order).toBe(SESSION_MENU_ORDER);
    expect(header?.order).toBe(SESSION_HEADER_MENU_ORDER);
    expect(row?.resolve({ sessionId: 'worker', displayTitle: 'Worker' })).toHaveLength(1);
    expect(row?.resolve({ sessionId: 'worker', displayTitle: 'Worker' })[0]?.id).toBe(
      SESSION_MENU_ACTION_ID,
    );
    const observed = row?.observe?.({ sessionId: 'worker', displayTitle: 'Worker' }) ?? [];
    expect(observed).toContain(controller);
    expect(observed).toContain(workspaces.list);
    dispose();
    expect(registered.size).toBe(0);
  });

  it('按当前状态显示接管或取消接管文案并执行显式动作', async () => {
    const { registered, request, controller, notify } = setup();
    const resolve = registered.get(`session:${SESSION_CONTROL_MENU_ID}`)?.resolve;
    const unmanaged = resolve?.({ sessionId: 'other' })?.[0];
    expect(unmanaged?.label).toBe('session.takeover');
    await unmanaged?.run?.();
    expect(request).toHaveBeenLastCalledWith({ sessionId: 'other', action: 'takeover' });
    expect(notify).toHaveBeenLastCalledWith('session.takeover.done', true);

    controller.store.set({
      ...SNAPSHOT,
      tasks: [{ id: 'task-1', title: '任务一', sessionId: 'worker' }],
    });
    const managed = resolve?.({ sessionId: 'worker' })?.[0];
    expect(managed?.label).toBe('session.release');
    await managed?.run?.();
    expect(request).toHaveBeenLastCalledWith({ sessionId: 'worker', action: 'release' });
    expect(controller.applyActionResult).toHaveBeenCalled();
    expect(controller.refresh).toHaveBeenCalled();
    expect(notify).toHaveBeenLastCalledWith('session.release.done', true);
  });

  it('调度会话、已归档会话、行停用或台账不可用时不出现在菜单', () => {
    const { registered, controller } = setup();
    const resolve = registered.get(`session:${SESSION_CONTROL_MENU_ID}`)?.resolve;
    expect(resolve?.({ sessionId: 'dispatch' })).toEqual([]);
    expect(resolve?.({ sessionId: 'archived' })).toEqual([]);
    controller.store.set({ ...SNAPSHOT, active: false });
    expect(resolve?.({ sessionId: 'worker' })).toEqual([]);
    controller.store.set({ ...SNAPSHOT, available: false });
    expect(resolve?.({ sessionId: 'worker' })).toEqual([]);
  });

  it('失败时显示本地化错误并保持菜单可用', async () => {
    const request = vi.fn(
      async (): Promise<ApiResult<SessionControlResult>> => ({
        ok: false,
        error: { code: 'already-managed', message: 'busy' },
      }),
    );
    const { registered, notify } = setup({ request });
    const action = registered.get(`session:${SESSION_CONTROL_MENU_ID}`)?.resolve({
      sessionId: 'worker',
    })?.[0];
    await action?.run?.();
    expect(notify).toHaveBeenCalledWith('session.error.alreadyManaged', false);
  });

  it('contextMenus 或 locale 缺失时返回空清理函数', () => {
    const dispose = installSessionControlMenus({
      controller: fakeController() as never,
      t: ((key: string) => key) as never,
    });
    expect(typeof dispose).toBe('function');
    expect(() => dispose()).not.toThrow();
  });

  it('未提供 workspaces 时只订阅控制器且不隐藏任何非调度会话', () => {
    const { registered, controller } = setup({}, { withWorkspaces: false });
    const row = registered.get(`session:${SESSION_CONTROL_MENU_ID}`);
    const observed = row?.observe?.({ sessionId: 'worker' }) ?? [];
    expect(observed).toEqual([controller]);
    expect(row?.resolve({ sessionId: 'worker' })).toHaveLength(1);
  });

  it('控制器快照更新时 observe 源触发重新解析', async () => {
    const { registered, controller } = setup();
    const row = registered.get(`session:${SESSION_CONTROL_MENU_ID}`);
    const listener = vi.fn();
    for (const source of row?.observe?.({ sessionId: 'worker' }) ?? []) {
      source.subscribe(listener);
    }
    controller.store.set({ ...SNAPSHOT, tasks: [] });
    expect(listener).toHaveBeenCalledOnce();
    expect(row?.resolve({ sessionId: 'worker' })[0]?.label).toBe('session.takeover');
  });
});
