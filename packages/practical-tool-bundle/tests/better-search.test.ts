// 更好的 grep & glob 测试：搜索根目录与参数映射、结果路径还原、错误写法、宿主回退、影子稳定与停用恢复。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  apply,
  hostSearchModuleOf,
  installSearchTools,
  type SearchAgentLike,
  type SearchHostContext,
} from '../src/better-search/index.ts';
import {
  createSearchTool,
  type HostSearchModule,
  normalizeGlob,
  type SearchToolDefinition,
} from '../src/better-search/tools.ts';
import type { Context } from '../src/types.ts';

let workdir = '';

beforeAll(() => {
  workdir = mkdtempSync(path.join(os.tmpdir(), 'dsh-better-search-'));
  mkdirSync(path.join(workdir, 'src', 'client'), { recursive: true });
  writeFileSync(path.join(workdir, 'src', 'a.ts'), '');
});

afterAll(() => {
  rmSync(workdir, { recursive: true, force: true });
});

/** 一次 ripgrep 调用的记录。 */
interface RunRecord {
  readonly cwd: string;
  readonly argv: readonly string[];
}

/** 构造宿主搜索模块桩：记录工作目录与参数，返回预设输出。 */
function makeModule(result: { stdout?: string; exitCode?: number; stderr?: string } = {}) {
  const runs: RunRecord[] = [];
  const module: HostSearchModule = {
    RAW_OUTPUT_MAX_BYTES: 1,
    SEARCH_GRACE_MS: 2,
    SEARCH_STDERR_MAX_BYTES: 3,
    SearchError: class extends Error {
      constructor(
        message: string,
        readonly code: string,
      ) {
        super(message);
      }
    },
    parseGlobArgs: (args) => args,
    parseGrepArgs: (args) => args,
    buildGlobCommand: (input) => ['glob', input.pattern],
    buildGrepCommand: (input) => ['grep', input.pattern, input.include ?? '', input.path ?? ''],
    parseGrepMatches: (stdout) =>
      stdout
        .split('\n')
        .filter(Boolean)
        .map((file) => ({ path: file, lineNumber: 1, line: 'x' })),
    toWorkdirRelative: (file, base) => {
      const relative = path.relative(base, file);
      if (relative === '') return '.';
      return relative.startsWith('..') || path.isAbsolute(relative) ? file : relative;
    },
    runRipgrep: async (ctx, _exec, _name, argv) => {
      const { workingDirectory } = ctx as { workingDirectory: { ensure(): Promise<string> } };
      runs.push({ cwd: await workingDirectory.ensure(), argv });
      return { stdout: '', exitCode: 0, stderr: '', ...result };
    },
  };
  return { module, runs };
}

/** 构造宿主工具定义。 */
function makeTool(toolName: string): SearchToolDefinition {
  return {
    name: toolName,
    description: 'host',
    parameters: { type: 'object', properties: {} },
    guidance: { text: 'host guidance' },
    output: { schema: { type: 'object' }, render: vi.fn(() => [{ type: 'text', text: 'host' }]) },
    execute: vi.fn(async () => 'host result'),
  };
}

/** 生成重新实现的工具；宿主拒绝时抛错。 */
function build(toolName: string, module: HostSearchModule, source = makeTool(toolName)) {
  const tool = createSearchTool(source, {
    host: module,
    subprocess: {},
    workdirOf: async () => workdir,
    platform: process.platform,
  });
  if (tool?.execute === undefined) throw new Error('未生成工具');
  return { source, tool, execute: tool.execute };
}

const exec = { signal: new AbortController().signal, agent: {} };

/** 读取渲染后的首个文本块。 */
function renderText(tool: SearchToolDefinition, args: unknown, value: unknown): string {
  const output = tool.output as {
    render(args: unknown, value: unknown): { text: string }[];
  };
  return output.render(args, value)[0]?.text ?? '';
}

describe('normalizeGlob', () => {
  it('去掉开头的 ./，保留锚定斜杠，仅在 Windows 上转换作为分隔符的反斜杠', () => {
    expect(normalizeGlob('pattern', './src/*.ts', 'linux')).toBe('src/*.ts');
    expect(normalizeGlob('pattern', '/*.ts', 'linux')).toBe('/*.ts');
    expect(normalizeGlob('pattern', 'src\\client\\*.ts', 'win32')).toBe('src/client/*.ts');
    expect(normalizeGlob('pattern', 'src\\\\[a\\]', 'win32')).toBe('src/\\[a\\]');
    expect(normalizeGlob('pattern', 'a\\*.ts', 'linux')).toBe('a\\*.ts');
  });

  it('拒绝盘符绝对路径、UNC 路径与上级目录，报错包含参数名', () => {
    for (const value of ['C:\\repo\\*.ts', 'C:/repo/*.ts', '\\\\srv\\share\\*.ts', '../*.ts']) {
      expect(() => normalizeGlob('include', value, 'win32')).toThrow(/^include /);
    }
    expect(() => normalizeGlob('pattern', 'src/../*.ts', 'linux')).toThrow();
    expect(normalizeGlob('pattern', 'a..b/*.ts', 'linux')).toBe('a..b/*.ts');
  });
});

describe('createSearchTool', () => {
  it('以 path 为工作目录运行，结果还原为相对会话工作目录的路径', async () => {
    const { module, runs } = makeModule({ stdout: `client${path.sep}b.ts\n` });
    const glob = build('glob', module);
    expect(await glob.execute({ pattern: 'client/*.ts', path: 'src' }, exec)).toEqual({
      root: 'src',
      paths: [path.join('src', 'client', 'b.ts')],
    });

    const grep = build('grep', module);
    expect(
      await grep.execute({ pattern: 'x', path: 'src', include: './client/*.ts' }, exec),
    ).toEqual({
      matches: [{ path: path.join('src', 'client', 'b.ts'), lineNumber: 1, line: 'x' }],
    });
    const root = path.join(workdir, 'src');
    expect(runs).toEqual([
      { cwd: root, argv: ['glob', 'client/*.ts'] },
      { cwd: root, argv: ['grep', 'x', 'client/*.ts', '.'] },
    ]);
  });

  it('缺省 path 使用会话工作目录，工作区外的结果保留绝对路径', async () => {
    const { module, runs } = makeModule({ stdout: 'a.ts\n' });
    const { execute } = build('glob', module);
    expect(await execute({ pattern: '*.ts' }, exec)).toEqual({ root: '.', paths: ['a.ts'] });

    const outside = path.dirname(workdir);
    expect(await execute({ pattern: '*.ts', path: outside }, exec)).toEqual({
      root: outside,
      paths: [path.join(outside, 'a.ts')],
    });
    expect(runs.map((run) => run.cwd)).toEqual([workdir, outside]);
  });

  it('grep 的 path 可以是文件，glob 的 path 必须是目录，路径不存在时报错', async () => {
    const { module, runs } = makeModule({ stdout: 'a.ts\n' });
    const grep = build('grep', module);
    expect(await grep.execute({ pattern: 'x', path: 'src/a.ts' }, exec)).toEqual({
      matches: [{ path: path.join('src', 'a.ts'), lineNumber: 1, line: 'x' }],
    });
    expect(runs).toEqual([{ cwd: path.join(workdir, 'src'), argv: ['grep', 'x', '', 'a.ts'] }]);

    const glob = build('glob', module);
    await expect(glob.execute({ pattern: '*', path: 'src/a.ts' }, exec)).rejects.toThrow('a.ts');
    await expect(glob.execute({ pattern: '*', path: 'missing' }, exec)).rejects.toThrow('missing');
    expect(runs).toHaveLength(1);
  });

  it('退出码 2 且有结果时附带诊断，无结果、模式非法或未知退出码时抛错', async () => {
    const partial = makeModule({ stdout: 'a.ts\n', exitCode: 2, stderr: 'denied' });
    expect(await build('glob', partial.module).execute({ pattern: '*' }, exec)).toEqual({
      root: '.',
      paths: ['a.ts'],
      incomplete: 'denied',
    });
    for (const [result, code] of [
      [{ exitCode: 2, stderr: 'denied' }, 'SEARCH_FAILED'],
      [{ stdout: 'a.ts\n', exitCode: 3 }, 'SEARCH_FAILED'],
      [
        { stdout: 'a.ts\n', exitCode: 2, stderr: 'rg: error parsing glob' },
        'SEARCH_INVALID_PATTERN',
      ],
    ] as const) {
      const { module } = makeModule(result);
      await expect(build('glob', module).execute({ pattern: '*' }, exec)).rejects.toMatchObject({
        code,
      });
    }
  });

  it('远程执行主机与类型不符的参数交由宿主执行', async () => {
    const { module, runs } = makeModule();
    const { source, execute } = build('grep', module);
    const remote = { ...exec, host: { id: 'remote' } };
    expect(await execute({ pattern: 'x' }, remote)).toBe('host result');
    expect(await execute({ pattern: 1 }, exec)).toBe('host result');
    expect(await execute(undefined, exec)).toBe('host result');
    expect(source.execute).toHaveBeenCalledTimes(3);
    expect(runs).toEqual([]);
  });

  it('空结果写明搜索范围，非空结果沿用宿主渲染，其余成员与 origin 保留', () => {
    const { module } = makeModule();
    const glob = build('glob', module);
    const text = renderText(glob.tool, { pattern: 'a/*.ts', path: 'lib' }, { paths: [] });
    expect(text).toContain('a/*.ts');
    expect(text).toContain('lib');
    expect(renderText(glob.tool, { pattern: '*' }, { paths: ['a'] })).toBe('host');
    const grep = build('grep', module);
    expect(renderText(grep.tool, { pattern: 'x', include: '*.md' }, { matches: [] })).toContain(
      '*.md',
    );
    expect(glob.tool.origin).toBe(glob.source);
    expect(glob.tool.guidance).toBe(glob.source.guidance);
  });

  it('非搜索工具或结构不符时返回 undefined', () => {
    const { module } = makeModule();
    expect(() => build('read', module)).toThrow();
    const { output: _output, ...rest } = makeTool('glob');
    expect(() => build('glob', module, rest as SearchToolDefinition)).toThrow();
  });
});

/** 构造带会话作用域的宿主。 */
function makeHost() {
  const listeners = new Map<string, Set<(...args: never[]) => unknown>>();
  const base = new Map<string, SearchToolDefinition>();
  const scoped = new Map<object, Map<string, SearchToolDefinition>>();
  const agents: SearchAgentLike[] = [];
  const cleanups: (() => void)[] = [];
  const warn = vi.fn();
  const emit = (event: string, payload?: unknown): void => {
    for (const listener of [...(listeners.get(event) ?? [])]) listener(payload as never);
  };
  const makeAgent = (): SearchAgentLike => {
    const own = new Map<string, SearchToolDefinition>();
    const agent: SearchAgentLike = {
      ctx: {
        tools: {
          register(tool) {
            if (own.has(tool.name)) throw new Error('duplicate');
            own.set(tool.name, tool);
            emit('tools/change');
            return () => {
              own.delete(tool.name);
              emit('tools/change');
            };
          },
        },
      },
    };
    scoped.set(agent, own);
    return agent;
  };
  const get = (toolName: string, scope?: object) =>
    (scope === undefined ? undefined : scoped.get(scope)?.get(toolName)) ?? base.get(toolName);
  const host = {
    agents: { list: () => agents },
    tools: { get },
    subprocess: {},
    workingDirectory: { ensure: async () => workdir },
    logger: { warn },
    on(event: string, listener: (...args: never[]) => unknown) {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set);
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
    effect(fn: () => () => void) {
      cleanups.push(fn());
    },
  } satisfies SearchHostContext;
  return { host, base, agents, emit, get, makeAgent, cleanups, warn };
}

describe('installSearchTools', () => {
  it('覆盖已有与新建会话，无关变更保持引用，宿主定义更新后重建，停用后恢复', async () => {
    const t = makeHost();
    const glob = makeTool('glob');
    t.base.set('glob', glob);
    t.base.set('grep', makeTool('grep'));
    const first = t.makeAgent();
    t.agents.push(first);
    const dispose = installSearchTools(t.host, makeModule().module);
    const second = t.makeAgent();
    t.agents.push(second);
    t.emit('agent/created', { agent: second });

    const before = [first, second].map((agent) => t.get('glob', agent));
    expect(before.every((tool) => tool?.origin === glob)).toBe(true);
    for (let i = 0; i < 10; i += 1) {
      t.emit('tools/change');
      await Promise.resolve();
    }
    expect([first, second].map((agent) => t.get('glob', agent))).toEqual(before);
    expect(t.get('glob', first)).toBe(before[0]);

    const grepBefore = t.get('grep', first);
    const updated = makeTool('glob');
    t.base.set('glob', updated);
    t.emit('tools/change');
    await Promise.resolve();
    expect(t.get('glob', first)?.origin).toBe(updated);
    expect(t.get('grep', first)).toBe(grepBefore);

    t.emit('agent/disposed', { agent: second });
    expect(t.get('glob', second)).toBe(updated);
    dispose();
    expect(t.get('glob', first)).toBe(updated);
    t.emit('tools/change');
    await Promise.resolve();
    expect(t.get('glob', first)).toBe(updated);
  });

  it('会话自有同名工具保持不变，缺少宿主工具时不注册', () => {
    const t = makeHost();
    t.base.set('glob', makeTool('glob'));
    const agent = t.makeAgent();
    const own = makeTool('glob');
    agent.ctx.tools.register(own);
    t.agents.push(agent);
    installSearchTools(t.host, makeModule().module)();
    expect(t.get('glob', agent)).toBe(own);
    expect(t.get('grep', agent)).toBeUndefined();
  });
});

describe('apply', () => {
  it('宿主模块可用时安装工具，缺失或导出不符时告警并保留宿主工具', async () => {
    const { module } = makeModule();
    expect(hostSearchModuleOf(module)).toBe(module);
    for (const loaded of [undefined, {}, { ...module, runRipgrep: undefined }]) {
      const t = makeHost();
      await apply(t.host as unknown as Context, undefined, async () => loaded);
      expect(t.warn).toHaveBeenCalledTimes(1);
      expect(t.cleanups).toHaveLength(0);
    }
    const t = makeHost();
    t.base.set('glob', makeTool('glob'));
    t.agents.push(t.makeAgent());
    await apply(t.host as unknown as Context, undefined, async () => module);
    expect(t.warn).not.toHaveBeenCalled();
    expect(t.get('glob', t.agents[0])?.origin).toBe(t.base.get('glob'));
    for (const cleanup of t.cleanups) cleanup();
    expect(t.get('glob', t.agents[0])).toBe(t.base.get('glob'));
  });
});
