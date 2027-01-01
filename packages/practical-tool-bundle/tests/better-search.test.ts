// 更好的 grep & glob 测试：搜索根目录与参数映射、结果路径还原、错误写法、宿主回退、影子稳定与停用恢复。
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  loadDirectoryIgnoreRules,
  shouldDisableParentIgnore,
} from '../src/better-search/ignore.ts';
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
import { matchGitignoreRules } from '../src/sidebar-file-tools/dir-search.ts';
import type { Context } from '../src/types.ts';

const DIR_LINK_TYPE = process.platform === 'win32' ? 'junction' : 'dir';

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

describe('ignore rules & parent-ignore relaxation (US1)', () => {
  it('按祖先 .gitignore / .ignore / .rgignore / .git/info/exclude 判定显式目录是否应屏蔽祖先忽略', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'dsh-better-search-ign-'));
    try {
      const repo = path.join(tmp, 'repo');
      mkdirSync(path.join(repo, '.git', 'info'), { recursive: true });
      mkdirSync(path.join(repo, 'packages', 'app', 'src'), { recursive: true });
      mkdirSync(path.join(repo, 'packages', 'app', 'dist', 'nested'), { recursive: true });
      mkdirSync(path.join(repo, 'deps', 'pkg', 'dist'), { recursive: true });
      mkdirSync(path.join(repo, 'node_modules', '.pnpm', 'pkg@1', 'node_modules', 'pkg'), {
        recursive: true,
      });
      mkdirSync(path.join(repo, 'build', 'keep'), { recursive: true });
      mkdirSync(path.join(repo, 'build', 'drop'), { recursive: true });
      mkdirSync(path.join(repo, 'excluded-by-info', 'sub'), { recursive: true });
      mkdirSync(path.join(repo, 'worktrees', 'sub', '.git'), { recursive: true });
      mkdirSync(path.join(repo, 'worktrees', 'sub', 'local_ignored'), { recursive: true });
      writeFileSync(
        path.join(repo, '.gitignore'),
        ['node_modules/', 'deps/', '**/dist/', 'build/*', '!build/keep/', 'worktrees/'].join('\n'),
      );
      writeFileSync(path.join(repo, '.git', 'info', 'exclude'), 'excluded-by-info/\n');
      writeFileSync(path.join(repo, 'worktrees', 'sub', '.gitignore'), 'local_ignored/\n');

      // 常规受追踪目录与否定规则保留的目录不屏蔽祖先忽略
      expect(await shouldDisableParentIgnore(repo)).toBe(false);
      expect(await shouldDisableParentIgnore(path.join(repo, 'packages', 'app'))).toBe(false);
      expect(await shouldDisableParentIgnore(path.join(repo, 'build', 'keep'))).toBe(false);

      // 被 .gitignore 或 .git/info/exclude 排除的目录及其任意深层子目录均屏蔽祖先忽略
      expect(await shouldDisableParentIgnore(path.join(repo, 'deps', 'pkg'))).toBe(true);
      expect(await shouldDisableParentIgnore(path.join(repo, 'packages', 'app', 'dist'))).toBe(
        true,
      );
      expect(
        await shouldDisableParentIgnore(path.join(repo, 'packages', 'app', 'dist', 'nested')),
      ).toBe(true);
      expect(await shouldDisableParentIgnore(path.join(repo, 'node_modules', '.pnpm'))).toBe(true);
      expect(await shouldDisableParentIgnore(path.join(repo, 'build', 'drop'))).toBe(true);
      expect(await shouldDisableParentIgnore(path.join(repo, 'excluded-by-info', 'sub'))).toBe(
        true,
      );

      // 外部目录经由仓库内软链接入时，跨越仓库边界应屏蔽外层祖先忽略
      const external = path.join(tmp, 'external-lib');
      mkdirSync(path.join(external, 'dist'), { recursive: true });
      const extLink = path.join(repo, 'ext-link');
      symlinkSync(external, extLink, DIR_LINK_TYPE);
      expect(await shouldDisableParentIgnore(extLink)).toBe(true);

      // 非 Git 目录的 .ignore 与 .rgignore 同样生效
      const nonGit = path.join(tmp, 'non-git');
      mkdirSync(path.join(nonGit, 'cache', 'items'), { recursive: true });
      mkdirSync(path.join(nonGit, 'rg-out', 'sub'), { recursive: true });
      mkdirSync(path.join(nonGit, 'plain'), { recursive: true });
      writeFileSync(path.join(nonGit, '.ignore'), 'cache/\n');
      writeFileSync(path.join(nonGit, '.rgignore'), 'rg-out/\n');
      expect(await shouldDisableParentIgnore(path.join(nonGit, 'plain'))).toBe(false);
      expect(await shouldDisableParentIgnore(path.join(nonGit, 'cache', 'items'))).toBe(true);
      expect(await shouldDisableParentIgnore(path.join(nonGit, 'rg-out', 'sub'))).toBe(true);

      // git worktree（.git 为文件指向 gitdir 与 commondir）能正确读取 info/exclude
      const commonGit = path.join(tmp, 'common-git');
      const wtGitDir = path.join(commonGit, 'worktrees', 'wt1');
      mkdirSync(path.join(commonGit, 'info'), { recursive: true });
      mkdirSync(wtGitDir, { recursive: true });
      writeFileSync(path.join(commonGit, 'info', 'exclude'), 'wt-secret/\n');
      writeFileSync(path.join(wtGitDir, 'commondir'), '../..\n');
      const wtRoot = path.join(tmp, 'wt1');
      mkdirSync(path.join(wtRoot, 'wt-secret', 'inner'), { recursive: true });
      mkdirSync(path.join(wtRoot, 'src'), { recursive: true });
      writeFileSync(path.join(wtRoot, '.git'), `gitdir: ${wtGitDir}\n`);
      expect(await shouldDisableParentIgnore(path.join(wtRoot, 'src'))).toBe(false);
      expect(await shouldDisableParentIgnore(path.join(wtRoot, 'wt-secret', 'inner'))).toBe(true);

      // loadDirectoryIgnoreRules：关闭祖先继承时仅遵守目录自身规则，开启时继承父规则
      const ownOnly = await loadDirectoryIgnoreRules(path.join(repo, 'worktrees', 'sub'), false);
      expect(matchGitignoreRules(ownOnly.rules, 'local_ignored', true)).toBe(true);
      expect(matchGitignoreRules(ownOnly.rules, 'dist', true)).toBe(false);

      const withAncestors = await loadDirectoryIgnoreRules(
        path.join(repo, 'packages', 'app'),
        true,
      );
      expect(matchGitignoreRules(withAncestors.rules, 'node_modules', true)).toBe(true);
      expect(matchGitignoreRules(withAncestors.rules, 'dist', true)).toBe(true);
      expect(matchGitignoreRules(withAncestors.rules, 'src', true)).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('grep 仅在显式 path 命中祖先忽略时注入 --no-ignore-parent，缺省 path、常规目录与单文件不注入', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'dsh-better-search-grep-ign-'));
    try {
      mkdirSync(path.join(tmp, '.git'), { recursive: true });
      mkdirSync(path.join(tmp, 'src'), { recursive: true });
      mkdirSync(path.join(tmp, 'deps', 'pkg', 'dist'), { recursive: true });
      writeFileSync(path.join(tmp, '.gitignore'), 'deps/\n**/dist/\n');
      writeFileSync(path.join(tmp, 'deps', 'pkg', 'dist', 'a.js'), 'needle\n');

      const runs: RunRecord[] = [];
      const base = makeModule({ stdout: 'dist/a.js\n' });
      const module: HostSearchModule = {
        ...base.module,
        buildGrepCommand: (input) => [
          '--json',
          `--regexp=${input.pattern}`,
          ...(input.include !== undefined ? [`--glob=${input.include}`] : []),
          '--',
          input.path ?? '.',
        ],
        runRipgrep: async (ctx, _exec, _name, argv) => {
          const { workingDirectory } = ctx as {
            workingDirectory: { ensure(): Promise<string> };
          };
          runs.push({ cwd: await workingDirectory.ensure(), argv });
          return { stdout: '', exitCode: 0, stderr: '' };
        },
      };
      const grep = createSearchTool(makeTool('grep'), {
        host: module,
        subprocess: {},
        workdirOf: async () => tmp,
        platform: process.platform,
      });
      if (grep?.execute === undefined) throw new Error('未生成 grep 工具');

      // 缺省 path：不注入
      await grep.execute({ pattern: 'needle' }, exec);
      // 常规受追踪目录：不注入
      await grep.execute({ pattern: 'needle', path: 'src' }, exec);
      // 显式被忽略目录：在 -- 前注入 --no-ignore-parent
      await grep.execute({ pattern: 'needle', path: 'deps/pkg' }, exec);
      // 单文件 path：不注入
      await grep.execute({ pattern: 'needle', path: 'deps/pkg/dist/a.js' }, exec);

      expect(runs.map((run) => run.argv)).toEqual([
        ['--json', '--regexp=needle', '--', '.'],
        ['--json', '--regexp=needle', '--', '.'],
        ['--json', '--regexp=needle', '--no-ignore-parent', '--', '.'],
        ['--json', '--regexp=needle', '--', 'a.js'],
      ]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
