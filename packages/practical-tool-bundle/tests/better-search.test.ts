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
import { batchSearchTargets, discoverSymlinkSubdirs } from '../src/better-search/symlinks.ts';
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

  it('空结果写明搜索范围并区分缺省与显式 path，非空结果沿用宿主渲染，其余成员与 origin 保留', () => {
    const { module } = makeModule();
    const glob = build('glob', module);
    const explicitGlobEmpty = renderText(
      glob.tool,
      { pattern: 'a/*.ts', path: 'lib' },
      { paths: [] },
    );
    const defaultGlobEmpty = renderText(glob.tool, { pattern: 'a/*.ts' }, { paths: [] });
    expect(explicitGlobEmpty).toContain('a/*.ts');
    expect(explicitGlobEmpty).toContain('lib');
    expect(explicitGlobEmpty).not.toContain('not followed');
    expect(defaultGlobEmpty).not.toBe(explicitGlobEmpty);
    expect(renderText(glob.tool, { pattern: '*' }, { paths: ['a'] })).toBe('host');
    const grep = build('grep', module);
    const explicitGrepEmpty = renderText(
      grep.tool,
      { pattern: 'x', path: 'lib', include: '*.md' },
      { matches: [] },
    );
    const defaultGrepEmpty = renderText(
      grep.tool,
      { pattern: 'x', include: '*.md' },
      { matches: [] },
    );
    expect(explicitGrepEmpty).toContain('*.md');
    expect(explicitGrepEmpty).toContain('lib');
    expect(explicitGrepEmpty).not.toContain('symlinked directories');
    expect(defaultGrepEmpty).toContain('*.md');
    expect(defaultGrepEmpty).not.toBe(explicitGrepEmpty);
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

describe('symlink discovery & batching (US2)', () => {
  it('通用发现直接软链、分组软链、嵌套软链，过滤循环、悬空与同可见度内部互链', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'dsh-better-search-sym-'));
    try {
      // 外部真实目录与嵌套软链目标
      const extShared = path.join(tmp, 'ext-shared');
      const extDeep = path.join(tmp, 'ext-deep');
      const extScoped = path.join(tmp, 'ext-scoped');
      mkdirSync(extShared, { recursive: true });
      mkdirSync(extDeep, { recursive: true });
      mkdirSync(extScoped, { recursive: true });
      symlinkSync(extDeep, path.join(extShared, 'nested-link'), DIR_LINK_TYPE);

      // 非 node_modules 软链集合目录：libs/
      const libs = path.join(tmp, 'libs');
      mkdirSync(path.join(libs, 'group'), { recursive: true });
      mkdirSync(path.join(libs, 'real-dir'), { recursive: true });
      mkdirSync(path.join(libs, '.hidden-store', 'secret-pkg'), { recursive: true });
      symlinkSync(extShared, path.join(libs, 'shared'), DIR_LINK_TYPE);
      symlinkSync(extScoped, path.join(libs, 'group', 'sub'), DIR_LINK_TYPE);
      // 可见软链指向隐藏存储池（同 pnpm node_modules/pkg -> .pnpm/... 结构）
      symlinkSync(
        path.join(libs, '.hidden-store', 'secret-pkg'),
        path.join(libs, 'exposed'),
        DIR_LINK_TYPE,
      );
      // 同可见度内部软链别名（libs/alias -> libs/real-dir）
      symlinkSync(path.join(libs, 'real-dir'), path.join(libs, 'alias'), DIR_LINK_TYPE);
      // 循环软链（指向自身搜索根）
      symlinkSync(libs, path.join(libs, 'loop-root'), DIR_LINK_TYPE);
      // 悬空联接点/软链（指向不存在的目标）
      const doomed = path.join(tmp, 'to-be-removed');
      mkdirSync(doomed, { recursive: true });
      symlinkSync(doomed, path.join(libs, 'broken-link'), DIR_LINK_TYPE);
      rmSync(doomed, { recursive: true, force: true });

      const discovered = await discoverSymlinkSubdirs(libs, { includeHidden: true });
      const posix = discovered.map((item) => item.replaceAll('\\', '/'));
      expect(posix).toContain('shared');
      expect(posix).toContain('shared/nested-link');
      expect(posix).toContain('group/sub');
      expect(posix).toContain('exposed');
      expect(posix).not.toContain('loop-root');
      expect(posix).not.toContain('broken-link');
      expect(posix).not.toContain('alias');

      // globFilter 显式以内部别名开头时放行该别名
      const withAliasFilter = await discoverSymlinkSubdirs(libs, {
        includeHidden: true,
        globFilter: 'alias/**/*.ts',
      });
      expect(withAliasFilter.map((item) => item.replaceAll('\\', '/'))).toContain('alias');

      // 模拟 .pnpm 同可见度内部互链网：不产生互链膨胀
      const store = path.join(tmp, 'store');
      const pkgA = path.join(store, 'a@1', 'node_modules', 'a');
      const pkgB = path.join(store, 'b@1', 'node_modules', 'b');
      mkdirSync(pkgA, { recursive: true });
      mkdirSync(pkgB, { recursive: true });
      symlinkSync(pkgB, path.join(store, 'a@1', 'node_modules', 'b'), DIR_LINK_TYPE);
      symlinkSync(pkgA, path.join(store, 'b@1', 'node_modules', 'a'), DIR_LINK_TYPE);
      expect(await discoverSymlinkSubdirs(store, { includeHidden: true })).toEqual([]);
      expect(await discoverSymlinkSubdirs(store, { includeHidden: false })).toEqual([]);

      // 扫描预算受限时优先覆盖非隐藏目录，不被隐藏目录耗尽预算
      const budgeted = path.join(tmp, 'budgeted');
      mkdirSync(path.join(budgeted, '.hidden-huge', 'd1'), { recursive: true });
      mkdirSync(path.join(budgeted, '.hidden-huge', 'd2'), { recursive: true });
      mkdirSync(path.join(budgeted, 'visible-group'), { recursive: true });
      symlinkSync(extScoped, path.join(budgeted, 'visible-group', 'pkg'), DIR_LINK_TYPE);
      const underBudget = await discoverSymlinkSubdirs(budgeted, {
        includeHidden: true,
        maxScanDirs: 2,
      });
      expect(underBudget.map((item) => item.replaceAll('\\', '/'))).toEqual(['visible-group/pkg']);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('grep 模式下跳过被生效忽略规则排除目录与隐藏目录中的软链', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'dsh-better-search-sym-ign-'));
    try {
      const extA = path.join(tmp, 'ext-a');
      const extB = path.join(tmp, 'ext-b');
      const extC = path.join(tmp, 'ext-c');
      mkdirSync(extA, { recursive: true });
      mkdirSync(extB, { recursive: true });
      mkdirSync(extC, { recursive: true });

      const repo = path.join(tmp, 'repo');
      mkdirSync(path.join(repo, '.git'), { recursive: true });
      mkdirSync(path.join(repo, 'node_modules'), { recursive: true });
      mkdirSync(path.join(repo, 'libs'), { recursive: true });
      mkdirSync(path.join(repo, '.hidden'), { recursive: true });
      writeFileSync(path.join(repo, '.gitignore'), 'node_modules/\n');
      symlinkSync(extA, path.join(repo, 'node_modules', 'pkg'), DIR_LINK_TYPE);
      symlinkSync(extB, path.join(repo, 'libs', 'shared'), DIR_LINK_TYPE);
      symlinkSync(extC, path.join(repo, '.hidden', 'link'), DIR_LINK_TYPE);

      const ignoreCtx = await loadDirectoryIgnoreRules(repo, true);
      const found = await discoverSymlinkSubdirs(repo, {
        includeHidden: false,
        ignore: ignoreCtx,
      });
      expect(found.map((item) => item.replaceAll('\\', '/'))).toEqual(['libs/shared']);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('batchSearchTargets 按字节预算切分且仅首批包含当前目录 .', () => {
    expect(batchSearchTargets([], 64)).toEqual([['.']]);
    expect(batchSearchTargets(['a', 'b'], 64)).toEqual([['.', 'a', 'b']]);
    expect(batchSearchTargets(['pkg-alpha', 'pkg-beta', 'pkg-gamma'], 20)).toEqual([
      ['.', 'pkg-alpha'],
      ['pkg-beta'],
      ['pkg-gamma'],
    ]);
  });

  it('显式 path 下自动附加软链目录为位置参数，缺省 path 不展开软链', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'dsh-better-search-exec-sym-'));
    try {
      const extPkg = path.join(tmp, 'ext-pkg');
      mkdirSync(extPkg, { recursive: true });
      writeFileSync(path.join(extPkg, 'index.ts'), 'needle\n');

      const repo = path.join(tmp, 'repo');
      mkdirSync(path.join(repo, '.git'), { recursive: true });
      mkdirSync(path.join(repo, 'node_modules', '@scope'), { recursive: true });
      writeFileSync(path.join(repo, '.gitignore'), 'node_modules/\n');
      symlinkSync(extPkg, path.join(repo, 'node_modules', '@scope', 'pkg'), DIR_LINK_TYPE);

      const runs: RunRecord[] = [];
      const base = makeModule();
      const scopedTarget = path.join('@scope', 'pkg');
      const module: HostSearchModule = {
        ...base.module,
        buildGlobCommand: (input) => ['--files', `--glob=${input.pattern}`],
        buildGrepCommand: (input) => [
          '--json',
          `--regexp=${input.pattern}`,
          '--',
          input.path ?? '.',
        ],
        runRipgrep: async (ctx, _exec, _name, argv) => {
          const { workingDirectory } = ctx as {
            workingDirectory: { ensure(): Promise<string> };
          };
          runs.push({ cwd: await workingDirectory.ensure(), argv });
          return {
            stdout: argv.includes(scopedTarget) ? `${path.join(scopedTarget, 'index.ts')}\n` : '',
            exitCode: 0,
            stderr: '',
          };
        },
      };

      const glob = createSearchTool(makeTool('glob'), {
        host: module,
        subprocess: {},
        workdirOf: async () => repo,
        platform: process.platform,
      });
      const grep = createSearchTool(makeTool('grep'), {
        host: module,
        subprocess: {},
        workdirOf: async () => repo,
        platform: process.platform,
      });
      if (glob?.execute === undefined || grep?.execute === undefined) {
        throw new Error('未生成工具');
      }

      // 缺省 path：不展开软链
      await glob.execute({ pattern: '*.ts' }, exec);
      // 显式 path：展开 @scope/pkg 并还原为相对 workdir 的逻辑路径
      const globRes = await glob.execute({ pattern: '**/*.ts', path: 'node_modules' }, exec);
      const grepRes = await grep.execute({ pattern: 'needle', path: 'node_modules' }, exec);

      expect(runs).toEqual([
        { cwd: repo, argv: ['--files', '--glob=*.ts'] },
        {
          cwd: path.join(repo, 'node_modules'),
          argv: ['--files', '--glob=**/*.ts', '--', '.', scopedTarget],
        },
        {
          cwd: path.join(repo, 'node_modules'),
          argv: ['--json', '--regexp=needle', '--no-ignore-parent', '--', '.', scopedTarget],
        },
      ]);
      expect(globRes).toEqual({
        root: 'node_modules',
        paths: [path.join('node_modules', '@scope', 'pkg', 'index.ts')],
      });
      expect(grepRes).toEqual({
        matches: [
          {
            path: path.join('node_modules', '@scope', 'pkg', 'index.ts'),
            lineNumber: 1,
            line: 'x',
          },
        ],
      });
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
