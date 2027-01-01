/**
 * 会话接管变化日志：调度工作区 `session-changes.json` 中待注入的界面接管或取消接管事件。
 * 界面操作追加，调度会话下一次 pre-step 注入后删除。导出 SESSION_CHANGES_FILE 与读写函数。
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { replaceFile } from '../atomic.ts';
import { escapeXmlAttribute } from './blocks.ts';
import { runSerial } from './git.ts';

/** 变化日志文件名。 */
export const SESSION_CHANGES_FILE = 'session-changes.json';

/** 界面动作类型。 */
export type SessionChangeAction = 'takeover' | 'release';

/** 一条待注入的界面接管变化记录。 */
export interface SessionChangeRecord {
  /** 形如 `<taskId>:<action>:<time>`，用于事件日志去重。 */
  readonly id: string;
  /** 带本机时区偏移的 ISO 时间。 */
  readonly time: string;
  readonly action: SessionChangeAction;
  readonly sessionId: string;
  readonly taskId: string;
  /** 任务或会话的单行标题。 */
  readonly title: string;
}

/** 文件内容。 */
interface SessionChangeState {
  version: 1;
  changes: SessionChangeRecord[];
}

function changesPath(root: string): string {
  return join(root, SESSION_CHANGES_FILE);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 判断一条记录字段完整且符合约束。 */
function isChangeRecord(value: unknown): value is SessionChangeRecord {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    value.id.trim() !== '' &&
    typeof value.time === 'string' &&
    Number.isFinite(Date.parse(value.time)) &&
    (value.action === 'takeover' || value.action === 'release') &&
    typeof value.sessionId === 'string' &&
    value.sessionId.trim() !== '' &&
    typeof value.taskId === 'string' &&
    value.taskId.trim() !== '' &&
    typeof value.title === 'string' &&
    value.title.trim() !== '' &&
    !/[\r\n]/.test(value.title)
  );
}

/** 读取文件；缺失、损坏、版本不符或任一记录非法时按空处理。 */
async function readState(root: string): Promise<SessionChangeState> {
  try {
    const parsed: unknown = JSON.parse(await readFile(changesPath(root), 'utf8'));
    if (!isRecord(parsed) || parsed.version !== 1 || !Array.isArray(parsed.changes)) {
      return { version: 1, changes: [] };
    }
    if (!parsed.changes.every(isChangeRecord)) return { version: 1, changes: [] };
    return { version: 1, changes: parsed.changes.map((change) => ({ ...change })) };
  } catch {
    return { version: 1, changes: [] };
  }
}

/** 原子写回整个文件。 */
async function writeState(root: string, state: SessionChangeState): Promise<void> {
  const file = changesPath(root);
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  await rm(file, { force: true });
  await replaceFile(temporary, file);
}

/**
 * 读取全部待注入记录，按时间与 id 升序。
 * @param root - 调度工作区根。
 */
export async function readSessionChanges(root: string): Promise<SessionChangeRecord[]> {
  const state = await readState(root);
  return state.changes.sort(
    (a, b) => Date.parse(a.time) - Date.parse(b.time) || a.id.localeCompare(b.id),
  );
}

/**
 * 追加一条记录；同 id 已存在时跳过，非法记录直接拒绝。
 * @param root - 调度工作区根。
 * @param record - 待注入记录。
 */
export function appendSessionChange(
  root: string,
  record: SessionChangeRecord,
): Promise<'written' | 'duplicate'> {
  if (!isChangeRecord(record)) {
    return Promise.reject(new Error('session change record is invalid'));
  }
  return runSerial(root, async () => {
    const state = await readState(root);
    if (state.changes.some((item) => item.id === record.id)) return 'duplicate';
    await writeState(root, { version: 1, changes: [...state.changes, { ...record }] });
    return 'written';
  });
}

/**
 * 删除满足条件的记录。
 * @param root - 调度工作区根。
 * @param predicate - 命中时删除。
 * @returns 删除的条数。
 */
export function removeSessionChanges(
  root: string,
  predicate: (record: SessionChangeRecord) => boolean,
): Promise<number> {
  return runSerial(root, async () => {
    const state = await readState(root);
    const kept = state.changes.filter((record) => !predicate(record));
    const removed = state.changes.length - kept.length;
    if (removed === 0) return 0;
    await writeState(root, { version: 1, changes: kept });
    return removed;
  });
}

/** 生成调度会话注入用的自闭合变化块。 */
export function sessionChangeBlock(record: SessionChangeRecord): string {
  const attributes = [
    `id="${escapeXmlAttribute(record.id)}"`,
    `action="${record.action}"`,
    `taskid="${escapeXmlAttribute(record.taskId)}"`,
    `sessionid="${escapeXmlAttribute(record.sessionId)}"`,
    `title="${escapeXmlAttribute(record.title)}"`,
    `time="${escapeXmlAttribute(record.time)}"`,
  ];
  return `<session_change ${attributes.join(' ')}/>`;
}
