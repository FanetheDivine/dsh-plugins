// 跨平台子进程与 CLI 输出辅助。关键导出：runCmd、runGit、commandExists、escapeCmdExeArg、parsePositiveInt、emitKeyValues、toCanonicalPath、resolveRealPath、normalizeComparePath、firstLine、sleepMs、checkGitBehind、formatCompactTimestamp。
import { type SpawnSyncOptionsWithStringEncoding, spawnSync } from 'node:child_process';
import {
  accessSync,
  closeSync,
  constants,
  existsSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

/** 子进程同步执行结果。 */
export interface CmdResult {
  status: number;
  stdout: string;
  stderr: string;
  error?: string;
}

/** 子进程执行选项。 */
export interface RunCmdOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  inheritStderr?: boolean;
}

/** 读取本地可执行文件首行 shebang，无法读取时返回空字符串。 */
function readShebang(filePath: string): string {
  let fd: number | undefined;
  try {
    fd = openSync(filePath, 'r');
    const buf = Buffer.alloc(128);
    const bytes = readSync(fd, buf, 0, buf.length, 0);
    const head = buf.subarray(0, bytes).toString('utf8');
    if (!head.startsWith('#!')) return '';
    return head.split(/\r?\n/, 1)[0] ?? '';
  } catch {
    return '';
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // 忽略关闭异常
      }
    }
  }
}

/** 判断目标路径是否为已存在的普通文件。 */
function isExistingFile(target: string): boolean {
  try {
    return existsSync(target) && statSync(target).isFile();
  } catch {
    return false;
  }
}

/** 判断文件是否具备可执行权限（非 Windows 额外校验 X_OK）。 */
function isExecutableFile(target: string): boolean {
  if (!isExistingFile(target)) return false;
  if (process.platform === 'win32') return true;
  try {
    accessSync(target, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** 判断命令字符串是否显式指向本地文件路径或脚本扩展名，防止 CWD 同名文件劫持裸命令。 */
function isExplicitLocalScript(command: string): boolean {
  if (command.includes('/') || command.includes('\\')) return true;
  return /\.(ts|mts|js|mjs|cjs)$/i.test(command);
}

/** 拆分并清洗 PATH 列表（兼容 Windows 自定义 env 与条目外层引号）。 */
function readPathDirs(env?: NodeJS.ProcessEnv): string[] {
  const raw = env?.PATH ?? env?.Path ?? process.env.PATH ?? process.env.Path ?? '';
  return raw
    .split(path.delimiter)
    .map((dir) => dir.trim().replace(/^"+|"+$/g, ''))
    .filter(Boolean);
}

/** 在 PATH 中查找 Windows .cmd/.bat 封装文件路径。 */
function findWindowsBatchShim(command: string, env?: NodeJS.ProcessEnv): string | undefined {
  if (/\.(cmd|bat)$/i.test(command) && isExistingFile(command)) return path.resolve(command);
  if (command.includes('/') || command.includes('\\')) {
    for (const ext of ['.cmd', '.bat']) {
      if (isExistingFile(`${command}${ext}`)) return path.resolve(`${command}${ext}`);
    }
    return undefined;
  }
  for (const dir of readPathDirs(env)) {
    for (const ext of ['.cmd', '.bat']) {
      const candidate = path.join(dir, `${command}${ext}`);
      if (isExistingFile(candidate)) return candidate;
    }
  }
  return undefined;
}

/** 若 Windows .cmd 封装属于标准 npm/pnpm Node CLI shim，直接解析出目标 JS 入口绕过 cmd.exe。 */
function resolveNodeCliFromCmdShim(shimPath: string): string | undefined {
  try {
    const content = readFileSync(shimPath, 'utf8');
    const match = /"%dp0%\\([^"\r\n]+\.(?:js|cjs|mjs))"/i.exec(content);
    if (!match?.[1]) return undefined;
    const entry = path.resolve(path.dirname(shimPath), match[1]);
    return isExistingFile(entry) ? entry : undefined;
  } catch {
    return undefined;
  }
}

/** 按 Windows cmd.exe /d /s /c 规则安全校验并引用非 Node 批处理参数（含批处理分隔符 , ; = 引用与元字符拒绝）。 */
export function escapeCmdExeArg(arg: string): string {
  if (/[\r\n\0"&|<>^%!]/.test(arg)) {
    throw new Error('Windows batch argument contains disallowed shell metacharacter');
  }
  if (arg === '') return '""';
  if (/[\s(),;=]/.test(arg)) {
    return `"${arg.replace(/(\\*)$/, '$1$1')}"`;
  }
  return arg;
}

/** 构造 spawnSync 选项，避开 exactOptionalPropertyTypes 的 undefined 字段问题。 */
function buildSpawnOptions(options: RunCmdOptions | undefined): SpawnSyncOptionsWithStringEncoding {
  const base: SpawnSyncOptionsWithStringEncoding = {
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
    stdio: options?.inheritStderr ? ['ignore', 'pipe', 'inherit'] : ['ignore', 'pipe', 'pipe'],
  };
  if (options?.cwd !== undefined) base.cwd = options.cwd;
  if (options?.env !== undefined) base.env = options.env;
  return base;
}

/** 将 spawnSync 返回值归一化为 CmdResult。 */
function toCmdResult(res: ReturnType<typeof spawnSync>): CmdResult {
  const stdout = typeof res.stdout === 'string' ? res.stdout : '';
  const stderr = typeof res.stderr === 'string' ? res.stderr : '';
  if (res.error) {
    return {
      status: res.status ?? 1,
      stdout,
      stderr: stderr || res.error.message,
      error: res.error.message,
    };
  }
  return {
    status: res.status ?? 1,
    stdout,
    stderr,
  };
}

/** 通过 Windows cmd.exe /d /s /c 与 windowsVerbatimArguments 安全执行非 Node .cmd/.bat 命令。 */
function runViaCmdExe(
  command: string,
  args: readonly string[],
  spawnOpts: SpawnSyncOptionsWithStringEncoding,
): CmdResult {
  if (/[\r\n\0"&|<>^%!]/.test(command)) {
    return {
      status: 1,
      stdout: '',
      stderr: 'invalid Windows batch command path',
      error: 'invalid command',
    };
  }
  const cmdToken = `"${command}"`;
  let escapedArgs: string[];
  try {
    escapedArgs = args.map(escapeCmdExeArg);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { status: 1, stdout: '', stderr: msg, error: msg };
  }
  const fullLine = `"${[cmdToken, ...escapedArgs].join(' ')}"`;
  return toCmdResult(
    spawnSync('cmd.exe', ['/d', '/s', '/c', fullLine], {
      ...spawnOpts,
      windowsVerbatimArguments: true,
    }),
  );
}

/** 跨平台执行外部命令或测试桩脚本（兼容 .ts/.js 桩、bash 桩与 Windows .cmd 封装）。 */
export function runCmd(
  command: string,
  args: readonly string[],
  options?: RunCmdOptions,
): CmdResult {
  const argList = [...args];
  const spawnOpts = buildSpawnOptions(options);

  if (isExplicitLocalScript(command) && isExistingFile(command)) {
    const resolvedScript = path.resolve(command);
    const ext = path.extname(resolvedScript).toLowerCase();
    if (ext === '.ts' || ext === '.mts' || ext === '.js' || ext === '.mjs' || ext === '.cjs') {
      return toCmdResult(spawnSync(process.execPath, [resolvedScript, ...argList], spawnOpts));
    }
    const shebang = readShebang(resolvedScript);
    if (shebang.includes('node')) {
      return toCmdResult(spawnSync(process.execPath, [resolvedScript, ...argList], spawnOpts));
    }
    if (process.platform === 'win32' && /\b(ba)?sh\b/.test(shebang)) {
      return toCmdResult(spawnSync('bash', [resolvedScript, ...argList], spawnOpts));
    }
  }

  if (process.platform === 'win32') {
    const isWinBatch = /\.(cmd|bat)$/i.test(command);
    if (isWinBatch) {
      const nodeEntry = resolveNodeCliFromCmdShim(command);
      if (nodeEntry) {
        return toCmdResult(spawnSync(process.execPath, [nodeEntry, ...argList], spawnOpts));
      }
      return runViaCmdExe(command, argList, spawnOpts);
    }
    const first = spawnSync(command, argList, spawnOpts);
    if (!first.error) return toCmdResult(first);
    const code = (first.error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'EINVAL' || code === 'ENOEXEC') {
      const shim = findWindowsBatchShim(command, options?.env);
      if (shim) {
        const nodeEntry = resolveNodeCliFromCmdShim(shim);
        if (nodeEntry) {
          return toCmdResult(spawnSync(process.execPath, [nodeEntry, ...argList], spawnOpts));
        }
        return runViaCmdExe(shim, argList, spawnOpts);
      }
    }
    return toCmdResult(first);
  }

  return toCmdResult(spawnSync(command, argList, spawnOpts));
}

/** 执行 git 命令并返回结果。 */
export function runGit(
  args: readonly string[],
  options?: { cwd?: string; inheritStderr?: boolean },
): CmdResult {
  return runCmd('git', args, options);
}

/** 检查命令在文件系统或 PATH 中是否可执行。 */
export function commandExists(command: string, env?: NodeJS.ProcessEnv): boolean {
  if (!command) return false;
  const winExts = (env?.PATHEXT ?? process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD')
    .split(';')
    .filter(Boolean)
    .map((e) => e.toLowerCase());

  if (command.includes('/') || command.includes('\\')) {
    if (isExecutableFile(command)) return true;
    if (process.platform === 'win32' && !path.extname(command)) {
      return winExts.some((ext) => isExecutableFile(`${command}${ext}`));
    }
    return false;
  }

  const dirs = readPathDirs(env);
  if (process.platform === 'win32') {
    const hasExt = Boolean(path.extname(command));
    for (const dir of dirs) {
      if (hasExt && isExecutableFile(path.join(dir, command))) return true;
      for (const ext of winExts) {
        if (isExecutableFile(path.join(dir, `${command}${ext}`))) return true;
      }
    }
    return false;
  }

  for (const dir of dirs) {
    if (isExecutableFile(path.join(dir, command))) return true;
  }
  return false;
}

/** 校验并解析正整数参数。 */
export function parsePositiveInt(
  value: string,
  flagName: string,
  dieFn: (message: string) => never,
): number {
  if (!/^[1-9][0-9]*$/.test(value)) {
    dieFn(`${flagName} must be a positive integer`);
  }
  return Number.parseInt(value, 10);
}

/** 以 JSON 对象或 KEY=VALUE 行输出键值对列表。 */
export function emitKeyValues(
  pairs: readonly (readonly [string, string | boolean])[],
  asJson: boolean,
): void {
  if (asJson) {
    const record: Record<string, string | boolean> = {};
    for (const [key, value] of pairs) {
      record[key] = value;
    }
    process.stdout.write(`${JSON.stringify(record)}\n`);
    return;
  }
  for (const [key, value] of pairs) {
    process.stdout.write(`${key}=${String(value)}\n`);
  }
}

/** 规范化路径为绝对正斜杠格式，供输出与统一展示使用。 */
export function toCanonicalPath(target: string): string {
  return path.resolve(target).replace(/\\+/g, '/').replace(/\/+$/, '') || '/';
}

/** 解析已存在路径的真实路径（展开符号链接与 Windows junction），不存在时回退 path.resolve。 */
export function resolveRealPath(target: string): string {
  try {
    return toCanonicalPath(realpathSync.native(target));
  } catch {
    return toCanonicalPath(target);
  }
}

/** 规范化路径用于跨平台等值与前缀比较（Windows 忽略大小写）。 */
export function normalizeComparePath(target: string): string {
  const canonical = toCanonicalPath(target);
  return process.platform === 'win32' ? canonical.toLowerCase() : canonical;
}

/** 提取错误文本的首行并去除回车符。 */
export function firstLine(text: string): string {
  for (const raw of text.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (trimmed) return trimmed;
  }
  return '';
}

/** 异步等待指定毫秒数。 */
export async function sleepMs(ms: number): Promise<void> {
  if (ms <= 0) return;
  await delay(ms);
}

/** 通过本地 git 校验 baseOid 是否为 headOid 的祖先；无法核验时返回 undefined 由调用方回退。 */
export function checkGitBehind(
  baseOid: string,
  headOid: string,
  baseBranch: string,
  headBranch: string,
): boolean | undefined {
  const hex40 = /^[0-9a-f]{40}$/i;
  if (!hex40.test(baseOid) || !hex40.test(headOid)) return undefined;
  if (runGit(['rev-parse', '--is-inside-work-tree']).status !== 0) return undefined;

  const hasCommit = (oid: string): boolean =>
    runGit(['cat-file', '-e', `${oid}^{commit}`]).status === 0;

  if (!hasCommit(baseOid) && baseBranch) {
    runGit(['fetch', '--quiet', 'origin', baseBranch]);
  }
  if (!hasCommit(headOid) && headBranch) {
    runGit(['fetch', '--quiet', 'origin', headBranch]);
  }
  if (!hasCommit(baseOid) || !hasCommit(headOid)) return undefined;

  return runGit(['merge-base', '--is-ancestor', baseOid, headOid]).status !== 0;
}

/** 构造紧凑本地时间戳（YYYYMMDDTHHMMSS）。 */
export function formatCompactTimestamp(now: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}T${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}
