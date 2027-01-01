/** 轮询 `/lark-super-agent/session/status` 的状态控制器，供菜单、命令与标题样式共用。 */

import type {
  ManagedTaskSummary,
  SessionControlResult,
  SessionControlStatus,
} from '../../lark-super-agent/session-control-contract.ts';
import type { ApiResult } from '../api.ts';
import { fetchSessionControlStatus } from './session-control-api.ts';
import { EMPTY_SESSION_CONTROL, type SessionControlSnapshot } from './session-ui-logic.ts';

/** 控制器依赖。 */
export interface SessionControlControllerOptions {
  readonly fetchStatus?: () => Promise<ApiResult<SessionControlStatus>>;
  /** 是否在创建后自动轮询；SSR 环境可关闭。 */
  readonly autoPoll?: boolean;
  /** 轮询间隔，默认 3000 毫秒。 */
  readonly intervalMs?: number;
}

/** 规范化状态接口返回；结构非法时返回 undefined。 */
export function normalizeSessionControlStatus(value: unknown): SessionControlSnapshot | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  if (record['active'] !== true || typeof record['available'] !== 'boolean') return undefined;
  const dispatch = record['dispatchSessionId'];
  if (dispatch !== null && typeof dispatch !== 'string') return undefined;
  if (!Array.isArray(record['tasks'])) return undefined;
  const tasks: ManagedTaskSummary[] = [];
  for (const item of record['tasks']) {
    if (typeof item !== 'object' || item === null) return undefined;
    const entry = item as Record<string, unknown>;
    if (
      typeof entry['id'] !== 'string' ||
      typeof entry['title'] !== 'string' ||
      typeof entry['sessionId'] !== 'string'
    ) {
      return undefined;
    }
    tasks.push({ id: entry['id'], title: entry['title'], sessionId: entry['sessionId'] });
  }
  return {
    active: true,
    loaded: true,
    available: record['available'],
    tasks,
    dispatchSessionId: dispatch,
  };
}

/** 构造行不可用时的已加载快照。 */
function inactiveSnapshot(): SessionControlSnapshot {
  return { active: false, loaded: true, available: false, tasks: [], dispatchSessionId: null };
}

/** 判断两份快照内容一致，避免无变化时通知订阅者。 */
function sameSnapshot(a: SessionControlSnapshot, b: SessionControlSnapshot): boolean {
  if (
    a.active !== b.active ||
    a.loaded !== b.loaded ||
    a.available !== b.available ||
    a.dispatchSessionId !== b.dispatchSessionId ||
    a.tasks.length !== b.tasks.length
  ) {
    return false;
  }
  for (let index = 0; index < a.tasks.length; index += 1) {
    const left = a.tasks[index];
    const right = b.tasks[index];
    if (
      left === undefined ||
      right === undefined ||
      left.id !== right.id ||
      left.title !== right.title ||
      left.sessionId !== right.sessionId
    ) {
      return false;
    }
  }
  return true;
}

/** 会话接管状态控制器：持续轮询状态接口并驱动所有界面入口。 */
export class SessionControlController {
  private readonly fetchStatus: () => Promise<ApiResult<SessionControlStatus>>;
  private readonly autoPoll: boolean;
  private readonly intervalMs: number;
  private snapshot: SessionControlSnapshot = EMPTY_SESSION_CONTROL;
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private inFlight: Promise<void> | undefined;
  private generation = 0;
  private disposed = false;

  constructor(options: SessionControlControllerOptions = {}) {
    this.fetchStatus = options.fetchStatus ?? fetchSessionControlStatus;
    this.autoPoll = options.autoPoll ?? true;
    this.intervalMs = options.intervalMs ?? 3000;
    if (this.autoPoll) this.start();
  }

  /** 读取当前快照。 */
  getSnapshot = (): SessionControlSnapshot => this.snapshot;

  /** 订阅快照变化。 */
  subscribe = (listener: () => void): (() => void) => {
    if (this.disposed) return () => undefined;
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** 启动轮询与首次拉取；重复调用无效果。 */
  start(): void {
    if (this.disposed || this.timer !== undefined) return;
    this.timer = setInterval(() => {
      void this.refresh();
    }, this.intervalMs);
    void this.refresh();
  }

  /** 手动刷新一次快照；并发调用共享同一次请求。 */
  refresh(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.inFlight !== undefined) return this.inFlight;
    const generation = this.generation;
    this.inFlight = this.fetchStatus()
      .then((result) => {
        if (this.disposed || generation !== this.generation) return;
        if (result.ok) {
          this.setSnapshot(normalizeSessionControlStatus(result.data) ?? inactiveSnapshot());
          return;
        }
        if (result.error.code === 'network') return;
        this.setSnapshot(inactiveSnapshot());
      })
      .catch(() => undefined)
      .finally(() => {
        if (generation === this.generation) this.inFlight = undefined;
      });
    return this.inFlight;
  }

  /** 将操作结果立即反映到本地快照，并丢弃仍在途的旧轮询结果。 */
  applyActionResult(result: SessionControlResult): void {
    if (this.disposed) return;
    const remaining = this.snapshot.tasks.filter(
      (task) => task.sessionId !== result.sessionId && task.id !== result.taskId,
    );
    const tasks =
      result.action === 'takeover'
        ? [...remaining, { id: result.taskId, title: result.title, sessionId: result.sessionId }]
        : remaining;
    this.generation += 1;
    this.inFlight = undefined;
    this.setSnapshot({
      ...this.snapshot,
      active: true,
      loaded: true,
      tasks,
    });
  }

  /** 停止轮询并清理订阅。 */
  dispose(): void {
    this.disposed = true;
    this.generation += 1;
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    this.inFlight = undefined;
    this.listeners.clear();
  }

  private setSnapshot(next: SessionControlSnapshot): void {
    if (sameSnapshot(this.snapshot, next)) return;
    this.snapshot = next;
    for (const listener of [...this.listeners]) listener();
  }
}
