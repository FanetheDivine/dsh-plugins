/**
 * `glob` 与 `grep` 的重新实现：以 `path` 为工作目录启动宿主 ripgrep，
 * 使 `pattern` 与 `include` 相对 `path` 匹配，再把结果路径还原为相对会话工作目录的形式。
 * 参数构建、进程启动与结果解析沿用宿主 `@deepseek-ai/dsh-tool-fs-search` 的导出函数。
 */
import { stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import { isRecord } from '../utils.ts';
import { loadDirectoryIgnoreRules, shouldDisableParentIgnore } from './ignore.ts';
import { batchSearchTargets, discoverSymlinkSubdirs } from './symlinks.ts';

/** 重新实现的工具名。 */
export const SEARCH_TOOL_NAMES = ['glob', 'grep'] as const;

/** 工具定义的最小结构。 */
export interface SearchToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
  readonly output?: unknown;
  readonly execute?: (args: unknown, exec: SearchExecution) => unknown;
  readonly [key: string]: unknown;
}

/** 工具执行上下文的最小结构。 */
export interface SearchExecution {
  readonly agent?: object;
  readonly signal: AbortSignal;
  /** 远程执行主机目标；本地执行时缺省。 */
  readonly host?: unknown;
}

/** 一次 ripgrep 运行的结果。 */
interface RipgrepRun {
  readonly stdout: string;
  readonly exitCode: number;
  readonly stderr: string;
}

/** 一条匹配行。 */
interface GrepMatch {
  readonly path: string;
  readonly lineNumber: number;
  readonly line: string;
}

/** `glob` 与 `grep` 的调用参数。 */
interface SearchInput {
  readonly pattern: string;
  readonly path?: string;
  readonly include?: string;
}

/** 宿主 `@deepseek-ai/dsh-tool-fs-search` 用到的导出。 */
export interface HostSearchModule {
  readonly RAW_OUTPUT_MAX_BYTES: number;
  readonly SEARCH_GRACE_MS: number;
  readonly SEARCH_STDERR_MAX_BYTES: number;
  readonly SearchError: new (message: string, code: string) => Error;
  parseGlobArgs(args: SearchInput): SearchInput;
  parseGrepArgs(args: SearchInput): SearchInput;
  buildGlobCommand(input: SearchInput): string[];
  buildGrepCommand(input: SearchInput): string[];
  parseGrepMatches(stdout: string): GrepMatch[];
  toWorkdirRelative(path: string, workdir: string): string;
  runRipgrep(
    ctx: object,
    exec: object,
    toolName: string,
    argv: readonly string[],
    rawOutputMaxBytes: number,
    graceMs: number,
    stderrMaxBytes: number,
  ): Promise<RipgrepRun>;
}

/** 执行搜索所需的宿主能力。 */
export interface SearchDeps {
  readonly host: HostSearchModule;
  readonly subprocess: unknown;
  /** 读取会话当前工作目录。 */
  readonly workdirOf: (agent: object | undefined, signal: AbortSignal) => Promise<string>;
  readonly platform: NodeJS.Platform;
}

const PATH_BASE =
  'absolute or relative to the session working directory. Defaults to the session working directory. ' +
  'Setting path explicitly searches symlinked subdirectories inside it; default workspace searches skip symlinked directories.';

/** 各工具的顶层描述与参数 Schema。 */
const TOOL_TEXT: Readonly<
  Record<string, { readonly description: string; readonly parameters: Record<string, unknown> }>
> = {
  glob: {
    description:
      'Find files, not directories, whose paths match a glob pattern, including hidden and ignored files. ' +
      'The pattern is matched relative to path, which can be any directory inside or outside the workspace. ' +
      'Returns paths in modification-time order; a result over the inline limit reports where the complete list was saved.',
    parameters: {
      type: 'object',
      properties: {
        pattern: {
          type: 'string',
          description:
            'Glob pattern relative to path (e.g. "**/*.ts", "src/**/*.test.js"). ' +
            'A pattern without "/" matches file names at any depth. A leading "/" matches only from path itself, so "/*.ts" lists its direct children.',
        },
        path: { type: 'string', description: `Directory to search, ${PATH_BASE}` },
      },
      required: ['pattern'],
    },
  },
  grep: {
    description:
      'Search file contents with a ripgrep regular expression. Returns matching lines with line numbers, grouped by file; ' +
      'a result over the inline limit reports where the complete match list was saved. ' +
      'Directory searches skip hidden files and files ignored by .gitignore; setting path to an ignored directory disables ancestor ignore files while keeping ignore files inside path.',
    parameters: {
      type: 'object',
      properties: {
        pattern: {
          type: 'string',
          description: 'Regular expression to search for (ripgrep syntax).',
        },
        path: { type: 'string', description: `File or directory to search, ${PATH_BASE}` },
        include: {
          type: 'string',
          description:
            'One glob filter for which files to search, relative to path (e.g. "*.ts", "src/**/*.{js,jsx}"). ' +
            'A filter without "/" matches file names at any depth. Lists and negation are not supported.',
        },
      },
      required: ['pattern'],
    },
  },
};

/**
 * 规范化相对 `path` 的 glob，并拒绝必然匹配不到文件的写法。
 * @param name - 参数名，用于报错。
 * @param value - 模型传入的 glob。
 * @param platform - 运行平台；Windows 上把充当分隔符的反斜杠换成 `/`。
 */
export function normalizeGlob(name: string, value: string, platform: NodeJS.Platform): string {
  let glob = platform === 'win32' ? value.replace(/\\(?![[\]{}!,])/g, '/') : value;
  while (glob.startsWith('./')) glob = glob.slice(2);
  if (/^\/\/|^[A-Za-z]:\//.test(glob) || glob.split('/').includes('..')) {
    throw new Error(
      `${name} must be relative to path. Move the leading directories of "${value}" into path.`,
    );
  }
  return glob;
}

/** 搜索目标：ripgrep 的工作目录，以及 `path` 指向文件时的文件名。 */
interface SearchTarget {
  readonly root: string;
  readonly file?: string;
}

/** 解析 `path`；不存在或类型不符时抛出可直接修正的错误。 */
async function resolveTarget(
  toolName: string,
  workdir: string,
  path: string | undefined,
): Promise<SearchTarget> {
  if (path === undefined) return { root: workdir };
  const absolute = resolve(workdir, path);
  const info = await stat(absolute).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      throw new Error(`path does not exist: ${absolute}`);
    }
    throw error;
  });
  if (info.isDirectory()) return { root: absolute };
  if (toolName === 'glob') throw new Error(`path must be a directory: ${absolute}`);
  return { root: dirname(absolute), file: basename(absolute) };
}

/** 检查单次 ripgrep 退出码；语法错误或未知退出码立即抛错，退出码 2 返回诊断供汇总。 */
function inspectBatchExit(
  host: HostSearchModule,
  toolName: string,
  run: RipgrepRun,
): string | undefined {
  if (run.exitCode === 0 || run.exitCode === 1) return undefined;
  if (/regex parse error|error parsing glob/i.test(run.stderr)) {
    throw new host.SearchError(
      `${toolName} pattern rejected by ripgrep: ${run.stderr}`,
      'SEARCH_INVALID_PATTERN',
    );
  }
  if (run.exitCode !== 2) {
    throw new host.SearchError(
      `${toolName} search failed (exit ${run.exitCode})${run.stderr === '' ? '' : `: ${run.stderr}`}`,
      'SEARCH_FAILED',
    );
  }
  return run.stderr;
}

/** 汇总所有批次的退出码 2 诊断：全部无结果时抛错，已有结果时返回合并诊断。 */
function finalizePartialDiagnostics(
  host: HostSearchModule,
  toolName: string,
  partialErrors: readonly string[],
  found: number,
): string | undefined {
  if (partialErrors.length === 0) return undefined;
  const combined = partialErrors.filter((text) => text !== '').join('\n');
  if (found === 0) {
    throw new host.SearchError(
      `${toolName} search failed (exit 2)${combined === '' ? '' : `: ${combined}`}`,
      'SEARCH_FAILED',
    );
  }
  return combined;
}

/** 在 `--` 之前插入一个 ripgrep 选项，无 `--` 时追加在末尾。 */
function insertFlagBeforeSeparator(argv: readonly string[], flag: string): string[] {
  const sepIndex = argv.indexOf('--');
  if (sepIndex === -1) return [...argv, flag];
  return [...argv.slice(0, sepIndex), flag, ...argv.slice(sepIndex)];
}

/** 为一批位置参数构造 ripgrep 命令参数；无额外软链目标时原样返回基础 argv。 */
function applyBatchTargets(
  isGlob: boolean,
  baseArgv: readonly string[],
  batch: readonly string[],
  hasExtraTargets: boolean,
): string[] {
  if (!hasExtraTargets) return [...baseArgv];
  const sepIndex = baseArgv.indexOf('--');
  if (sepIndex !== -1) {
    return [...baseArgv.slice(0, sepIndex + 1), ...batch];
  }
  if (isGlob) return [...baseArgv, '--', ...batch];
  const tail = baseArgv[baseArgv.length - 1];
  return tail === '.' ? [...baseArgv.slice(0, -1), ...batch] : [...baseArgv, ...batch];
}

/** 在本地执行一次搜索，返回宿主输出 Schema 对应的规范结果值。 */
async function search(
  toolName: string,
  args: SearchInput,
  exec: SearchExecution,
  deps: SearchDeps,
): Promise<Record<string, unknown>> {
  const { host } = deps;
  const isGlob = toolName === 'glob';
  const input = isGlob ? host.parseGlobArgs(args) : host.parseGrepArgs(args);
  const workdir = await deps.workdirOf(exec.agent, exec.signal);
  const target = await resolveTarget(toolName, workdir, input.path);
  const normalizedGlob = isGlob
    ? normalizeGlob('pattern', input.pattern, deps.platform)
    : input.include !== undefined
      ? normalizeGlob('include', input.include, deps.platform)
      : undefined;

  const explicitDir = input.path !== undefined && target.file === undefined;
  const noIgnoreParent =
    !isGlob && explicitDir && (await shouldDisableParentIgnore(target.root, deps.platform));
  const symlinkTargets = explicitDir
    ? await discoverSymlinkSubdirs(target.root, {
        includeHidden: isGlob,
        ...(isGlob ? {} : { ignore: await loadDirectoryIgnoreRules(target.root, !noIgnoreParent) }),
        globFilter: normalizedGlob,
        platform: deps.platform,
        signal: exec.signal,
      })
    : [];

  // grep 显式传入搜索目标：缺省时 ripgrep 会把没有可搜索文件的目录报告为错误。
  const rawArgv = isGlob
    ? host.buildGlobCommand({ pattern: normalizedGlob ?? input.pattern })
    : host.buildGrepCommand({
        pattern: input.pattern,
        path: target.file ?? '.',
        ...(normalizedGlob !== undefined ? { include: normalizedGlob } : {}),
      });
  const baseArgv = noIgnoreParent
    ? insertFlagBeforeSeparator(rawArgv, '--no-ignore-parent')
    : rawArgv;
  const hasExtraTargets = symlinkTargets.length > 0;
  const batches = hasExtraTargets ? batchSearchTargets(symlinkTargets) : [['.']];

  const display = (filePath: string): string =>
    host.toWorkdirRelative(join(target.root, filePath), workdir);
  const globPaths: string[] = [];
  const seenGlob = new Set<string>();
  const grepMatches: GrepMatch[] = [];
  const seenGrep = new Set<string>();
  const partialErrors: string[] = [];

  for (const batch of batches) {
    const argv = applyBatchTargets(isGlob, baseArgv, batch, hasExtraTargets);
    // 宿主 runRipgrep 从上下文读取工作目录，这里替换为搜索根目录。
    const run = await host.runRipgrep(
      { subprocess: deps.subprocess, workingDirectory: { ensure: async () => target.root } },
      { signal: exec.signal, agent: exec.agent ?? {} },
      toolName,
      argv,
      host.RAW_OUTPUT_MAX_BYTES,
      host.SEARCH_GRACE_MS,
      host.SEARCH_STDERR_MAX_BYTES,
    );
    const partial = inspectBatchExit(host, toolName, run);
    if (partial !== undefined) partialErrors.push(partial);

    if (isGlob) {
      for (const line of run.stdout.split('\n')) {
        if (line === '') continue;
        const resolvedPath = display(line);
        if (!seenGlob.has(resolvedPath)) {
          seenGlob.add(resolvedPath);
          globPaths.push(resolvedPath);
        }
      }
    } else {
      for (const match of host.parseGrepMatches(run.stdout)) {
        const resolvedPath = display(match.path);
        const key = `${resolvedPath}\0${match.lineNumber}\0${match.line}`;
        if (!seenGrep.has(key)) {
          seenGrep.add(key);
          grepMatches.push({ ...match, path: resolvedPath });
        }
      }
    }
  }

  const found = isGlob ? globPaths.length : grepMatches.length;
  const incomplete = finalizePartialDiagnostics(host, toolName, partialErrors, found);
  return {
    ...(isGlob
      ? { root: host.toWorkdirRelative(target.root, workdir), paths: globPaths }
      : { matches: grepMatches }),
    ...(incomplete !== undefined ? { incomplete } : {}),
  };
}

/** 生成空结果文本，写明实际搜索范围与被跳过的内容。 */
function emptyResultText(toolName: string, args: SearchInput): string {
  if (toolName === 'glob') {
    if (args.path !== undefined) {
      return `No files found matching "${args.pattern}" relative to ${args.path}.`;
    }
    return `No files found matching "${args.pattern}" relative to the session working directory. Symlinked directories are skipped when path is omitted; pass path explicitly to search them.`;
  }
  const filter = args.include ? ` in files matching "${args.include}"` : '';
  if (args.path !== undefined) {
    return `No matches found${filter} relative to ${args.path}. Directory searches skip hidden subdirectories unless path points to them directly.`;
  }
  return `No matches found${filter} relative to the session working directory. Directory searches skip hidden files, ignored files, and symlinked directories when path is omitted.`;
}

/** 判断调用参数的字段类型是否符合 Schema；不符时交由宿主生成参数错误。 */
function isSearchInput(args: unknown): args is SearchInput {
  return (
    isRecord(args) &&
    typeof args.pattern === 'string' &&
    (args.path === undefined || typeof args.path === 'string') &&
    (args.include === undefined || typeof args.include === 'string')
  );
}

/**
 * 基于宿主定义生成重新实现的 `glob` 或 `grep`。
 * 其余成员沿用宿主定义；`origin` 指向宿主定义，宿主据此保存超量结果。
 * 远程执行主机上的调用交由宿主实现处理。
 * @param tool - 宿主工具定义。
 * @param deps - 执行搜索所需的宿主能力。
 * @returns 新定义；工具名或结构不符时返回 `undefined`。
 */
export function createSearchTool(
  tool: SearchToolDefinition,
  deps: SearchDeps,
): SearchToolDefinition | undefined {
  const text = TOOL_TEXT[tool.name];
  const { execute, output } = tool;
  if (text === undefined || typeof execute !== 'function') return undefined;
  if (!isRecord(output) || typeof output.render !== 'function') return undefined;
  const hostRender = output.render as (args: unknown, value: unknown) => unknown;
  return {
    ...tool,
    ...text,
    output: {
      ...output,
      render: (args: unknown, value: unknown): unknown => {
        const items = isRecord(value) ? (value.paths ?? value.matches) : undefined;
        if (!Array.isArray(items) || items.length > 0 || !isSearchInput(args)) {
          return hostRender(args, value);
        }
        return [{ type: 'text', text: emptyResultText(tool.name, args) }];
      },
    },
    execute: async (args: unknown, exec: SearchExecution): Promise<unknown> => {
      if (exec.host !== undefined || !isSearchInput(args)) return execute(args, exec);
      return search(tool.name, args, exec, deps);
    },
    origin: tool,
  };
}
