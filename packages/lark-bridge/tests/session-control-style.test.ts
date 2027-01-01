// 被接管会话标题样式测试：样式目标去重、选择器转义与无文档环境降级。
import { describe, expect, it } from 'vitest';

import {
  installSessionTitleStyles,
  type StyleControllerLike,
} from '../src/client/lark-super-agent/session-style.ts';
import {
  escapeCssString,
  managedSessionIds,
  type SessionControlSnapshot,
} from '../src/client/lark-super-agent/session-ui-logic.ts';

const SNAPSHOT: SessionControlSnapshot = {
  active: true,
  loaded: true,
  available: true,
  tasks: [
    { id: 'task-1', title: '任务一', sessionId: 'worker-a' },
    { id: 'task-2', title: '任务二', sessionId: 'worker-b' },
  ],
  dispatchSessionId: 'dispatch',
};

function fakeController(snapshot: SessionControlSnapshot = SNAPSHOT): StyleControllerLike {
  let current = snapshot;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next: SessionControlSnapshot) {
      current = next;
      for (const listener of [...listeners]) listener();
    },
  } as StyleControllerLike & { set(next: SessionControlSnapshot): void };
}

describe('会话标题样式目标', () => {
  it('仅为行启用且台账可用时的被接管会话输出样式目标', () => {
    expect(managedSessionIds(SNAPSHOT)).toEqual(['worker-a', 'worker-b']);
    expect(managedSessionIds({ ...SNAPSHOT, active: false })).toEqual([]);
    expect(managedSessionIds({ ...SNAPSHOT, available: false })).toEqual([]);
  });

  it('去重并排除调度会话与空会话标识', () => {
    expect(
      managedSessionIds({
        ...SNAPSHOT,
        tasks: [
          { id: 'task-1', title: '一', sessionId: 'worker-a' },
          { id: 'task-2', title: '二', sessionId: 'worker-a' },
          { id: 'task-3', title: '三', sessionId: 'dispatch' },
          { id: 'task-4', title: '四', sessionId: '' },
          { id: 'task-5', title: '五', sessionId: 'worker-b' },
        ],
      }),
    ).toEqual(['worker-a', 'worker-b']);
  });

  it('会话标识中的引号、反斜杠与控制字符被安全转义', () => {
    const escaped = escapeCssString('a"b\\c\nd\re\ff');
    expect(escaped).toBe('a\\"b\\\\c\\a d\\d e\\c f');
    expect(escaped).not.toContain('\n');
    expect(escaped).not.toContain('\r');
    expect(escaped).not.toContain('\f');
  });

  it('没有可用文档时安装函数返回空清理函数', () => {
    const dispose = installSessionTitleStyles(fakeController(), undefined);
    expect(typeof dispose).toBe('function');
    expect(() => dispose()).not.toThrow();
  });
});
