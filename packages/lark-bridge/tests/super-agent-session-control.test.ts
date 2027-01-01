// 全局会话接管服务测试：状态快照、静默接管与取消接管、变化日志与错误码。
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { runGit } from '../src/lark-super-agent/git.ts';
import { isoTime, readTaskState } from '../src/lark-super-agent/notes.ts';
import {
  type AgentLike,
  type ContextLike,
  SuperAgentService,
} from '../src/lark-super-agent/service.ts';
import {
  readSessionChanges,
  SESSION_CHANGES_FILE,
} from '../src/lark-super-agent/session-changes.ts';

const directories: string[] = [];

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'super-agent-control-'));
  directories.push(directory);
  return directory;
}

async function bridgeHome(workspaceRoot: string | null, sessionId: string | null = 'dispatch') {
  const home = await temporaryDirectory();
  await mkdir(join(home, 'lark-bridge'), { recursive: true });
  await writeFile(
    join(home, 'lark-bridge', 'state.json'),
    JSON.stringify({ workspaceRoot, sessionId }),
    'utf8',
  );
  return home;
}

function makeContext(services: Record<string, unknown>): ContextLike {
  return {
    get: ((name: string) => services[name]) as ContextLike['get'],
    logger: { warn: vi.fn() },
  };
}

function workerServices(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const session = { id: 'worker', header: { cwd: '/project' } };
  return {
    sessionController: {
      resolveAgent: async (id: string) =>
        id === 'worker' ? { agent: { session } as AgentLike } : null,
    },
    sessionTitle: { get: () => ({ title: 'Worker Title' }) },
    ...overrides,
  };
}

const NOW = new Date(2026, 0, 2, 0, 0, 0, 0);

beforeAll(async () => {
  await runGit(['--version']);
  process.env.GIT_CONFIG_COUNT = '2';
  process.env.GIT_CONFIG_KEY_0 = 'user.name';
  process.env.GIT_CONFIG_VALUE_0 = 'Lark Super Agent Test';
  process.env.GIT_CONFIG_KEY_1 = 'user.email';
  process.env.GIT_CONFIG_VALUE_1 = 'lark-super-agent@example.invalid';
});

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('会话接管服务状态与静默操作', { timeout: 30000 }, () => {
  it('状态快照返回活动标记、可用性、任务摘要与调度会话标识', async () => {
    const root = await temporaryDirectory();
    const home = await bridgeHome(root);
    const service = new SuperAgentService(makeContext(workerServices()), { home });

    await expect(service.sessionControlStatus()).resolves.toEqual({
      active: true,
      available: true,
      tasks: [],
      dispatchSessionId: 'dispatch',
    });

    const { taskId } = await service.createTask({
      title: 'Worker Title',
      sessionId: 'worker',
      workspaceId: null,
      cwd: '/project',
      message: { text: 'start' },
    });
    await expect(service.sessionControlStatus()).resolves.toEqual({
      active: true,
      available: true,
      tasks: [{ id: taskId, title: 'Worker Title', sessionId: 'worker' }],
      dispatchSessionId: 'dispatch',
    });

    const unavailableHome = await bridgeHome(null);
    const unavailable = new SuperAgentService(makeContext({}), { home: unavailableHome });
    await expect(unavailable.sessionControlStatus()).resolves.toEqual({
      active: true,
      available: false,
      tasks: [],
      dispatchSessionId: 'dispatch',
    });
  });

  it('任务台账损坏时状态不可用', async () => {
    const root = await temporaryDirectory();
    const home = await bridgeHome(root);
    await writeFile(join(root, 'message-task-status.json'), '{broken', 'utf8');
    const service = new SuperAgentService(makeContext({}), { home });

    await expect(service.sessionControlStatus()).resolves.toEqual({
      active: true,
      available: false,
      tasks: [],
      dispatchSessionId: 'dispatch',
    });
  });

  it('界面接管建立任务并写变化日志，不触发接管补发上报', async () => {
    const root = await temporaryDirectory();
    const home = await bridgeHome(root, 'dispatch');
    const time = isoTime(NOW);
    const service = new SuperAgentService(
      makeContext(
        workerServices({
          workspaceRegistry: { archivedSessionIds: [] },
        }),
      ),
      { home, now: () => NOW },
    );
    const catchUp = vi.fn(async () => undefined);
    service.setTakeoverReporter({ catchUp });

    const result = await service.applySessionAction('worker', 'takeover');

    expect(result).toMatchObject({
      sessionId: 'worker',
      action: 'takeover',
      title: 'Worker Title',
    });
    expect(catchUp).not.toHaveBeenCalled();
    const taskState = await readTaskState(root);
    expect(taskState.tasks).toHaveLength(1);
    expect(taskState.tasks[0]).toMatchObject({ sessionId: 'worker', title: 'Worker Title' });
    const changes = await readSessionChanges(root);
    expect(changes).toEqual([
      {
        id: `${result.taskId}:takeover:${time}`,
        time,
        action: 'takeover',
        sessionId: 'worker',
        taskId: result.taskId,
        title: 'Worker Title',
      },
    ]);
  });

  it('toggle 在未接管时接管，在已接管时取消接管并写入 release 记录，任务以 unmanaged 结束', async () => {
    const root = await temporaryDirectory();
    const home = await bridgeHome(root, 'dispatch');
    let now = NOW;
    const service = new SuperAgentService(
      makeContext(
        workerServices({
          workspaceRegistry: { archivedSessionIds: [] },
        }),
      ),
      { home, now: () => now },
    );
    const catchUp = vi.fn(async () => undefined);
    service.setTakeoverReporter({ catchUp });

    const taken = await service.applySessionAction('worker', 'toggle');
    expect(taken).toMatchObject({ sessionId: 'worker', action: 'takeover', title: 'Worker Title' });
    expect(catchUp).not.toHaveBeenCalled();

    now = new Date(NOW.getTime() + 1000);
    const released = await service.applySessionAction('worker', 'toggle');
    expect(released).toEqual({
      sessionId: 'worker',
      action: 'release',
      taskId: taken.taskId,
      title: 'Worker Title',
    });
    expect(catchUp).not.toHaveBeenCalled();
    await expect(readTaskState(root)).resolves.toMatchObject({ tasks: [] });
    const archived = JSON.parse(
      await readFile(join(root, 'archive', taken.taskId, 'task.json'), 'utf8'),
    ) as { endReason: string };
    expect(archived.endReason).toBe('unmanaged');

    const changes = await readSessionChanges(root);
    expect(changes.map((change) => change.action)).toEqual(['takeover', 'release']);
    expect(changes[1]).toMatchObject({
      action: 'release',
      sessionId: 'worker',
      taskId: taken.taskId,
      title: 'Worker Title',
    });
    const rawFile = JSON.parse(await readFile(join(root, SESSION_CHANGES_FILE), 'utf8')) as {
      changes: unknown[];
    };
    expect(rawFile.changes).toHaveLength(2);
  });

  it('显式动作按前置条件返回稳定错误码', async () => {
    const root = await temporaryDirectory();
    const home = await bridgeHome(root, 'dispatch');
    const service = new SuperAgentService(
      makeContext(
        workerServices({
          workspaceRegistry: { archivedSessionIds: ['archived'] },
        }),
      ),
      { home },
    );

    await expect(service.applySessionAction('  ', 'takeover')).rejects.toMatchObject({
      code: 'invalid-session',
    });
    await expect(service.applySessionAction('dispatch', 'takeover')).rejects.toMatchObject({
      code: 'dispatch-session',
    });
    await expect(service.applySessionAction('archived', 'takeover')).rejects.toMatchObject({
      code: 'archived-session',
    });
    await expect(service.applySessionAction('ghost', 'takeover')).rejects.toMatchObject({
      code: 'session-not-found',
    });
    await expect(service.applySessionAction('worker', 'release')).rejects.toMatchObject({
      code: 'not-managed',
    });

    await service.applySessionAction('worker', 'takeover');
    await expect(service.applySessionAction('worker', 'takeover')).rejects.toMatchObject({
      code: 'already-managed',
    });

    const brokenRoot = await temporaryDirectory();
    const brokenHome = await bridgeHome(brokenRoot, 'dispatch');
    await writeFile(join(brokenRoot, 'message-task-status.json'), '{broken', 'utf8');
    const broken = new SuperAgentService(makeContext(workerServices()), { home: brokenHome });
    await expect(broken.applySessionAction('worker', 'takeover')).rejects.toMatchObject({
      code: 'ledger-invalid',
    });
  });

  it('调度工作区缺失或会话服务缺失时返回对应错误码', async () => {
    const missingHome = await bridgeHome(null);
    const noWorkspace = new SuperAgentService(makeContext(workerServices()), {
      home: missingHome,
    });
    await expect(noWorkspace.applySessionAction('worker', 'takeover')).rejects.toMatchObject({
      code: 'workspace-unavailable',
    });

    const root = await temporaryDirectory();
    const home = await bridgeHome(root);
    const noController = new SuperAgentService(makeContext({}), { home });
    await expect(noController.applySessionAction('worker', 'takeover')).rejects.toMatchObject({
      code: 'service-unavailable',
    });

    const resolveFailure = new SuperAgentService(
      makeContext({
        sessionController: {
          resolveAgent: async () => {
            throw new Error('host unavailable');
          },
        },
      }),
      { home },
    );
    await expect(resolveFailure.applySessionAction('worker', 'takeover')).rejects.toThrow(
      'host unavailable',
    );
  });

  it('既有 manageSession 工具路径仍然补发上报且不写界面变化日志', async () => {
    const root = await temporaryDirectory();
    const home = await bridgeHome(root);
    const service = new SuperAgentService(makeContext(workerServices()), { home });
    const catchUp = vi.fn(async () => undefined);
    service.setTakeoverReporter({ catchUp });

    const result = await service.manageSession('worker');

    expect(catchUp).toHaveBeenCalledExactlyOnceWith('worker', result.taskId);
    await expect(readSessionChanges(root)).resolves.toEqual([]);
  });
});
