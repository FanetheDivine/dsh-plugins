// 会话变化日志测试：记录校验、追加去重、读取排序、删除与注入块转义。
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  appendSessionChange,
  readSessionChanges,
  removeSessionChanges,
  SESSION_CHANGES_FILE,
  type SessionChangeRecord,
  sessionChangeBlock,
} from '../src/lark-super-agent/session-changes.ts';

const directories: string[] = [];

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'session-changes-'));
  directories.push(directory);
  return directory;
}

function record(overrides: Partial<SessionChangeRecord> = {}): SessionChangeRecord {
  return {
    id: 'task-1:release:2026-01-02T00:00:00.000+08:00',
    time: '2026-01-02T00:00:00.000+08:00',
    action: 'release',
    sessionId: 'worker',
    taskId: 'task-1',
    title: '修复登录',
    ...overrides,
  };
}

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('会话变化日志', () => {
  it('文件缺失时返回空列表，追加后按时间升序读取并跳过重复 id', async () => {
    const root = await temporaryDirectory();
    await expect(readSessionChanges(root)).resolves.toEqual([]);

    const later = record({
      id: 'task-2:takeover:2026-01-02T01:00:00.000+08:00',
      time: '2026-01-02T01:00:00.000+08:00',
      action: 'takeover',
      sessionId: 'other',
      taskId: 'task-2',
      title: '另一个任务',
    });
    const earlier = record();
    await expect(appendSessionChange(root, later)).resolves.toBe('written');
    await expect(appendSessionChange(root, earlier)).resolves.toBe('written');
    await expect(appendSessionChange(root, earlier)).resolves.toBe('duplicate');
    await expect(readSessionChanges(root)).resolves.toEqual([earlier, later]);

    const stored = JSON.parse(await readFile(join(root, SESSION_CHANGES_FILE), 'utf8')) as {
      version: number;
      changes: SessionChangeRecord[];
    };
    expect(stored.version).toBe(1);
    expect(stored.changes).toHaveLength(2);
  });

  it('删除满足条件的记录并返回删除条数', async () => {
    const root = await temporaryDirectory();
    await appendSessionChange(root, record({ id: 'keep', sessionId: 'keep' }));
    await appendSessionChange(root, record({ id: 'drop', sessionId: 'drop' }));
    await expect(removeSessionChanges(root, (item) => item.sessionId === 'drop')).resolves.toBe(1);
    await expect(readSessionChanges(root)).resolves.toMatchObject([{ id: 'keep' }]);
    await expect(removeSessionChanges(root, () => false)).resolves.toBe(0);
  });

  it('文件损坏、版本不符或任一记录非法时按空列表处理', async () => {
    const root = await temporaryDirectory();
    const path = join(root, SESSION_CHANGES_FILE);

    await writeFile(path, '{broken', 'utf8');
    await expect(readSessionChanges(root)).resolves.toEqual([]);

    await writeFile(path, JSON.stringify({ version: 2, changes: [record()] }), 'utf8');
    await expect(readSessionChanges(root)).resolves.toEqual([]);

    await writeFile(path, JSON.stringify({ version: 1, changes: 'bad' }), 'utf8');
    await expect(readSessionChanges(root)).resolves.toEqual([]);

    await writeFile(
      path,
      JSON.stringify({
        version: 1,
        changes: [record(), { ...record({ id: 'bad' }), action: 'other' }],
      }),
      'utf8',
    );
    await expect(readSessionChanges(root)).resolves.toEqual([]);
  });

  it('追加非法记录时拒绝，标题与时间必须符合约束', async () => {
    const root = await temporaryDirectory();
    await expect(appendSessionChange(root, record({ title: 'line\nbreak' }))).rejects.toThrow(
      'session change record is invalid',
    );
    await expect(appendSessionChange(root, record({ time: 'not-a-time' }))).rejects.toThrow(
      'session change record is invalid',
    );
    await expect(appendSessionChange(root, record({ action: 'toggle' as never }))).rejects.toThrow(
      'session change record is invalid',
    );
  });

  it('注入块按契约输出属性并转义取值', () => {
    expect(
      sessionChangeBlock(
        record({
          id: 'task&1:t',
          action: 'takeover',
          sessionId: 'session"1',
          taskId: 'task<1>',
          title: '修复 & "登录"',
          time: '2026-01-02T00:00:00.000+08:00',
        }),
      ),
    ).toBe(
      '<session_change id="task&amp;1:t" action="takeover" taskid="task&lt;1&gt;" sessionid="session&quot;1" title="修复 &amp; &quot;登录&quot;" time="2026-01-02T00:00:00.000+08:00"/>',
    );
  });
});
