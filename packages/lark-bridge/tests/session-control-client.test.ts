// 会话接管客户端逻辑测试：状态控制器、动作执行与错误本地化、纯判定函数。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ApiResult } from '../src/client/api.ts';
import { runSessionAction } from '../src/client/lark-super-agent/session-control.ts';
import { SessionControlController } from '../src/client/lark-super-agent/session-status-controller.ts';
import {
  EMPTY_SESSION_CONTROL,
  escapeCssString,
  isManagedSession,
  isSessionControlAvailable,
  managedSessionIds,
  sessionActionFor,
  sessionActionLabelKey,
  sessionControlErrorKey,
} from '../src/client/lark-super-agent/session-ui-logic.ts';
import type {
  SessionControlResult,
  SessionControlStatus,
} from '../src/lark-super-agent/session-control-contract.ts';

const STATUS: SessionControlStatus = {
  active: true,
  available: true,
  tasks: [{ id: 'task-1', title: '任务一', sessionId: 'worker' }],
  dispatchSessionId: 'dispatch',
};

const RESULT: SessionControlResult = {
  sessionId: 'worker',
  action: 'takeover',
  taskId: 'task-2',
  title: '新任务',
};

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('会话接管状态控制器', () => {
  it('初始不可用，拉取有效快照后通知订阅者，非法结构按禁用处理', async () => {
    let next: ApiResult<SessionControlStatus> = ok(STATUS);
    const fetchStatus = vi.fn(async () => next);
    const controller = new SessionControlController({ fetchStatus, autoPoll: false });
    const listener = vi.fn();
    controller.subscribe(listener);

    expect(controller.getSnapshot()).toEqual(EMPTY_SESSION_CONTROL);
    await controller.refresh();
    expect(controller.getSnapshot()).toEqual({
      active: true,
      loaded: true,
      available: true,
      tasks: STATUS.tasks,
      dispatchSessionId: 'dispatch',
    });
    expect(listener).toHaveBeenCalledOnce();

    await controller.refresh();
    expect(listener).toHaveBeenCalledOnce();

    next = ok({ ...STATUS, active: false } as unknown as SessionControlStatus);
    await controller.refresh();
    expect(controller.getSnapshot()).toEqual({
      active: false,
      loaded: true,
      available: false,
      tasks: [],
      dispatchSessionId: null,
    });
    expect(listener).toHaveBeenCalledTimes(2);

    next = { ok: true, data: { active: true, available: true, tasks: 'bad' } as never };
    await controller.refresh();
    expect(controller.getSnapshot().active).toBe(false);
    controller.dispose();
  });

  it('网络错误保留上一份快照，非网络错误将状态置为不可用', async () => {
    let next: ApiResult<SessionControlStatus> = ok(STATUS);
    const fetchStatus = vi.fn(async () => next);
    const controller = new SessionControlController({ fetchStatus, autoPoll: false });
    await controller.refresh();
    const loaded = controller.getSnapshot();

    next = { ok: false, error: { code: 'network', message: 'offline' } };
    await controller.refresh();
    expect(controller.getSnapshot()).toBe(loaded);

    next = { ok: false, error: { code: 'not-found', message: 'missing' } };
    await controller.refresh();
    expect(controller.getSnapshot()).toMatchObject({ active: false, loaded: true, tasks: [] });
    controller.dispose();
  });

  it('自动轮询按间隔拉取，dispose 清理计时器与订阅', async () => {
    const fetchStatus = vi.fn(async () => ok(STATUS));
    const controller = new SessionControlController({ fetchStatus });
    await flushMicrotasks();
    expect(fetchStatus).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);

    const listener = vi.fn();
    controller.subscribe(listener);
    listener.mockClear();
    await vi.advanceTimersToNextTimerAsync();
    await flushMicrotasks();
    expect(fetchStatus).toHaveBeenCalledTimes(2);

    controller.dispose();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchStatus).toHaveBeenCalledTimes(2);
  });

  it('接受操作结果后立即本地更新并刷新，丢弃旧的在途请求', async () => {
    const pending = deferred<ApiResult<SessionControlStatus>>();
    const fetchStatus = vi
      .fn<() => Promise<ApiResult<SessionControlStatus>>>()
      .mockResolvedValueOnce(ok(STATUS))
      .mockReturnValueOnce(pending.promise);
    const controller = new SessionControlController({ fetchStatus, autoPoll: false });
    await controller.refresh();
    const stale = controller.refresh();

    controller.applyActionResult({ ...RESULT, sessionId: 'worker', action: 'takeover' });
    expect(controller.getSnapshot().tasks).toEqual([
      { id: RESULT.taskId, title: RESULT.title, sessionId: 'worker' },
    ]);
    pending.resolve(ok(STATUS));
    await stale;
    expect(controller.getSnapshot().tasks[0]?.id).toBe(RESULT.taskId);

    controller.applyActionResult({
      sessionId: 'worker',
      action: 'release',
      taskId: RESULT.taskId,
      title: RESULT.title,
    });
    expect(controller.getSnapshot().tasks).toEqual([]);
    controller.dispose();
  });

  it('并发刷新共享同一次请求，dispose 后不再更新', async () => {
    const pending = deferred<ApiResult<SessionControlStatus>>();
    const fetchStatus = vi.fn(() => pending.promise);
    const controller = new SessionControlController({ fetchStatus, autoPoll: false });
    const first = controller.refresh();
    const second = controller.refresh();
    expect(fetchStatus).toHaveBeenCalledOnce();
    controller.dispose();
    pending.resolve(ok(STATUS));
    await Promise.all([first, second]);
    expect(controller.getSnapshot()).toEqual(EMPTY_SESSION_CONTROL);
  });
});

describe('会话接管动作执行', () => {
  it('成功执行后应用结果、刷新并提示接管或取消接管成功', async () => {
    const controller = new SessionControlController({
      fetchStatus: vi.fn(async () => ok(STATUS)),
      autoPoll: false,
    });
    await controller.refresh();
    const applyActionResult = vi.spyOn(controller, 'applyActionResult');
    const refresh = vi.spyOn(controller, 'refresh');
    const notify = vi.fn();
    const request = vi.fn(async () => ok(RESULT));
    const t = (key: string) => key;

    const result = await runSessionAction('worker', 'toggle', {
      controller,
      request,
      notify,
      t: t as never,
    });

    expect(result).toEqual(RESULT);
    expect(request).toHaveBeenCalledWith({ sessionId: 'worker', action: 'toggle' });
    expect(applyActionResult).toHaveBeenCalledWith(RESULT);
    expect(refresh).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith('session.takeover.done', true);

    request.mockResolvedValueOnce(ok({ ...RESULT, action: 'release' }));
    await runSessionAction('worker', 'release', {
      controller,
      request,
      notify,
      t: t as never,
    });
    expect(notify).toHaveBeenLastCalledWith('session.release.done', true);
    controller.dispose();
  });

  it('失败时按错误码显示本地化反馈且不改变状态', async () => {
    const controller = new SessionControlController({
      fetchStatus: vi.fn(async () => ok(STATUS)),
      autoPoll: false,
    });
    await controller.refresh();
    const before = controller.getSnapshot();
    const applyActionResult = vi.spyOn(controller, 'applyActionResult');
    const notify = vi.fn();
    const request = vi.fn(async () => ({
      ok: false as const,
      error: { code: 'already-managed', message: 'busy' },
    }));
    const t = (key: string) => key;

    await expect(
      runSessionAction('worker', 'takeover', {
        controller,
        request,
        notify,
        t: t as never,
      }),
    ).resolves.toBeUndefined();
    expect(applyActionResult).not.toHaveBeenCalled();
    expect(controller.getSnapshot()).toBe(before);
    expect(notify).toHaveBeenCalledWith('session.error.alreadyManaged', false);
    controller.dispose();
  });

  it('错误码映射覆盖全部业务码并对未知码回退', () => {
    expect(sessionControlErrorKey('invalid-request')).toBe('session.error.invalidRequest');
    expect(sessionControlErrorKey('invalid-session')).toBe('session.error.invalidSession');
    expect(sessionControlErrorKey('dispatch-session')).toBe('session.error.dispatchSession');
    expect(sessionControlErrorKey('archived-session')).toBe('session.error.archivedSession');
    expect(sessionControlErrorKey('already-managed')).toBe('session.error.alreadyManaged');
    expect(sessionControlErrorKey('not-managed')).toBe('session.error.notManaged');
    expect(sessionControlErrorKey('session-not-found')).toBe('session.error.sessionNotFound');
    expect(sessionControlErrorKey('workspace-unavailable')).toBe(
      'session.error.workspaceUnavailable',
    );
    expect(sessionControlErrorKey('ledger-invalid')).toBe('session.error.ledgerInvalid');
    expect(sessionControlErrorKey('service-unavailable')).toBe('session.error.serviceUnavailable');
    expect(sessionControlErrorKey('internal')).toBe('session.error.internal');
    expect(sessionControlErrorKey('unknown')).toBe('session.error.generic');
  });
});

describe('会话接管界面纯逻辑', () => {
  const snapshot = {
    active: true,
    loaded: true,
    available: true,
    tasks: STATUS.tasks,
    dispatchSessionId: 'dispatch',
  };

  it('按启用、可用、调度会话与归档集合判定入口可用性', () => {
    expect(isSessionControlAvailable(snapshot, 'worker')).toBe(true);
    expect(isSessionControlAvailable(snapshot, 'dispatch')).toBe(false);
    expect(isSessionControlAvailable(snapshot, 'archived', ['archived'])).toBe(false);
    expect(isSessionControlAvailable(snapshot, '  ')).toBe(false);
    expect(isSessionControlAvailable({ ...snapshot, active: false }, 'worker')).toBe(false);
    expect(isSessionControlAvailable({ ...snapshot, available: false }, 'worker')).toBe(false);
  });

  it('根据当前任务判定动作方向与文案键', () => {
    expect(isManagedSession(snapshot, 'worker')).toBe(true);
    expect(isManagedSession(snapshot, 'other')).toBe(false);
    expect(sessionActionFor(snapshot, 'worker')).toBe('release');
    expect(sessionActionFor(snapshot, 'other')).toBe('takeover');
    expect(sessionActionLabelKey(true)).toBe('session.release');
    expect(sessionActionLabelKey(false)).toBe('session.takeover');
  });

  it('只为启用且可用的快照输出去重的被接管会话标识', () => {
    expect(
      managedSessionIds({
        ...snapshot,
        tasks: [
          { id: 'task-1', title: '一', sessionId: 'worker' },
          { id: 'task-2', title: '二', sessionId: 'other' },
          { id: 'task-3', title: '三', sessionId: 'worker' },
        ],
      }),
    ).toEqual(['worker', 'other']);
    expect(managedSessionIds({ ...snapshot, active: false })).toEqual([]);
    expect(managedSessionIds({ ...snapshot, available: false })).toEqual([]);
  });

  it('CSS 字符串转义处理引号、反斜杠与控制字符', () => {
    expect(escapeCssString('a"b\\c')).toBe('a\\"b\\\\c');
    expect(escapeCssString('line\nbreak')).toBe('line\\a break');
  });
});
