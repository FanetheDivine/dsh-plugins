#!/usr/bin/env node
// npm 版本轮询脚本：等待 npm registry 上最新版本号与目标版本一致，支持 NPM_BIN 测试桩覆盖。
import { spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { resolvePackageDir } from '../../../../scripts/release-archive.ts';

/** 帮助文本。 */
const HELP = [
  'Wait until the npm registry reports the target version as the latest version.',
  '',
  'Usage: node .agents/skills/release/scripts/wait-npm-version.ts [--pkg DIR_OR_NAME] [--package NAME] [--version VERSION] [--interval SEC] [--timeout SEC] [--max-errors N]',
  '',
  'When --pkg is provided, package name and version default to packages/<pkg>/package.json. NPM_BIN overrides npm.',
].join('\n');

/** 输出错误并以 1 退出。 */
function die(message: string): never {
  process.stderr.write(`ERROR: [wait-npm-version] ${message}\n`);
  process.exit(1);
}

/** 校验正整数选项。 */
function parsePositiveInt(value: string, flag: string): number {
  if (!/^[1-9][0-9]*$/.test(value)) die(`${flag} must be a positive integer`);
  return Number.parseInt(value, 10);
}

/** 判断路径是否为已存在的普通文件。 */
function isExistingFile(target: string): boolean {
  try {
    return existsSync(target) && statSync(target).isFile();
  } catch {
    return false;
  }
}

/** 读取本地脚本首行 shebang 并确保在 finally 中关闭文件句柄。 */
function readShebang(filePath: string): string {
  let fd: number | undefined;
  try {
    fd = openSync(filePath, 'r');
    const buf = Buffer.alloc(128);
    const bytes = readSync(fd, buf, 0, buf.length, 0);
    return buf.subarray(0, bytes).toString('utf8').split(/\r?\n/, 1)[0] ?? '';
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

/** 在 PATH 中查找 Windows .cmd/.bat 封装文件路径。 */
function findWindowsBatchShim(command: string): string | undefined {
  if (/\.(cmd|bat)$/i.test(command) && isExistingFile(command)) return path.resolve(command);
  if (command.includes('/') || command.includes('\\')) {
    for (const ext of ['.cmd', '.bat']) {
      if (isExistingFile(`${command}${ext}`)) return path.resolve(`${command}${ext}`);
    }
    return undefined;
  }
  const dirs = (process.env.PATH ?? process.env.Path ?? '')
    .split(path.delimiter)
    .map((d) => d.trim().replace(/^"+|"+$/g, ''))
    .filter(Boolean);
  for (const dir of dirs) {
    for (const ext of ['.cmd', '.bat']) {
      const candidate = path.join(dir, `${command}${ext}`);
      if (isExistingFile(candidate)) return candidate;
    }
  }
  return undefined;
}

/** 若 Windows .cmd 属于标准 npm Node CLI shim，直接解析目标 JS 入口绕过 cmd.exe。 */
function resolveNodeCliFromCmdShim(shimPath: string): string | undefined {
  try {
    const match = /"%dp0%\\([^"\r\n]+\.(?:js|cjs|mjs))"/i.exec(readFileSync(shimPath, 'utf8'));
    if (!match?.[1]) return undefined;
    const entry = path.resolve(path.dirname(shimPath), match[1]);
    return isExistingFile(entry) ? entry : undefined;
  } catch {
    return undefined;
  }
}

/** 按 Windows cmd.exe /d /s /c 规则安全校验并引用非 Node 批处理参数。 */
function escapeCmdExeArg(arg: string): string {
  if (/[\r\n\0"&|<>^%!]/.test(arg)) {
    throw new Error('Windows batch argument contains disallowed shell metacharacter');
  }
  if (arg === '') return '""';
  if (/[\s(),;=]/.test(arg)) {
    return `"${arg.replace(/(\\*)$/, '$1$1')}"`;
  }
  return arg;
}

/** 跨平台调用 npm 或测试桩。 */
function runNpm(
  npmBin: string,
  args: readonly string[],
): { status: number; stdout: string; stderr: string } {
  const opts = { encoding: 'utf8' as const, maxBuffer: 10 * 1024 * 1024 };
  const isLocalPath =
    npmBin.includes('/') || npmBin.includes('\\') || /\.(ts|mts|js|mjs|cjs)$/i.test(npmBin);

  if (isLocalPath && isExistingFile(npmBin)) {
    const ext = path.extname(npmBin).toLowerCase();
    if (ext === '.ts' || ext === '.mts' || ext === '.js' || ext === '.mjs' || ext === '.cjs') {
      const r = spawnSync(process.execPath, [npmBin, ...args], opts);
      return {
        status: r.status ?? 1,
        stdout: r.stdout ?? '',
        stderr: r.stderr || r.error?.message || '',
      };
    }
    const head = readShebang(npmBin);
    if (head.startsWith('#!') && head.includes('node')) {
      const r = spawnSync(process.execPath, [npmBin, ...args], opts);
      return {
        status: r.status ?? 1,
        stdout: r.stdout ?? '',
        stderr: r.stderr || r.error?.message || '',
      };
    }
    if (process.platform === 'win32' && head.startsWith('#!') && /\b(ba)?sh\b/.test(head)) {
      const r = spawnSync('bash', [npmBin, ...args], opts);
      return {
        status: r.status ?? 1,
        stdout: r.stdout ?? '',
        stderr: r.stderr || r.error?.message || '',
      };
    }
  }

  const runViaCmd = (cmdTarget: string): { status: number; stdout: string; stderr: string } => {
    if (/[\r\n\0"&|<>^%!]/.test(cmdTarget)) {
      return { status: 1, stdout: '', stderr: 'invalid Windows batch command path' };
    }
    try {
      const fullLine = `"${[`"${cmdTarget}"`, ...args.map(escapeCmdExeArg)].join(' ')}"`;
      const r = spawnSync('cmd.exe', ['/d', '/s', '/c', fullLine], {
        ...opts,
        windowsVerbatimArguments: true,
      });
      return {
        status: r.status ?? 1,
        stdout: r.stdout ?? '',
        stderr: r.stderr || r.error?.message || '',
      };
    } catch (err) {
      return { status: 1, stdout: '', stderr: err instanceof Error ? err.message : String(err) };
    }
  };

  if (process.platform === 'win32') {
    const isWinBatch = /\.(cmd|bat)$/i.test(npmBin);
    if (isWinBatch) {
      const entry = resolveNodeCliFromCmdShim(npmBin);
      if (!entry) return runViaCmd(npmBin);
      const r = spawnSync(process.execPath, [entry, ...args], opts);
      return {
        status: r.status ?? 1,
        stdout: r.stdout ?? '',
        stderr: r.stderr || r.error?.message || '',
      };
    }
    const first = spawnSync(npmBin, [...args], opts);
    if (!first.error) {
      return { status: first.status ?? 1, stdout: first.stdout ?? '', stderr: first.stderr ?? '' };
    }
    const shim = findWindowsBatchShim(npmBin);
    if (shim) {
      const entry = resolveNodeCliFromCmdShim(shim);
      if (!entry) return runViaCmd(shim);
      const r = spawnSync(process.execPath, [entry, ...args], opts);
      return {
        status: r.status ?? 1,
        stdout: r.stdout ?? '',
        stderr: r.stderr || r.error?.message || '',
      };
    }
    return {
      status: first.status ?? 1,
      stdout: first.stdout ?? '',
      stderr: first.stderr || first.error.message,
    };
  }

  const res = spawnSync(npmBin, [...args], opts);
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? '',
    stderr: res.stderr || res.error?.message || '',
  };
}

/** 规范化脚本路径以安全判断是否作为主入口直接执行。 */
function isMainEntry(metaUrl: string): boolean {
  const invoked = process.argv[1];
  if (!invoked) return false;
  const norm = (target: string): string => {
    let resolved: string;
    try {
      resolved = realpathSync.native(target);
    } catch {
      resolved = path.resolve(target);
    }
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return norm(invoked) === norm(fileURLToPath(metaUrl));
}

/** 解析轮询目标的包名与目标版本号，供 CLI 与单测共用。 */
export function resolveWaitTarget(options: {
  readonly rootDir: string;
  readonly pkgSelector?: string;
  readonly pkgName?: string;
  readonly targetVersion?: string;
}): { readonly pkgName: string; readonly targetVersion: string } {
  let pkgName = options.pkgName?.trim() ?? '';
  let targetVersion = options.targetVersion?.trim() ?? '';
  const pkgSelector = options.pkgSelector?.trim() ?? '';

  if (!pkgName || !targetVersion) {
    const pkgDir = pkgSelector ? resolvePackageDir(options.rootDir, pkgSelector) : options.rootDir;
    const pkgFile = path.join(pkgDir, 'package.json');
    if (!existsSync(pkgFile)) {
      throw new Error(`package.json not found: ${pkgFile}`);
    }
    let manifest: { name?: unknown; version?: unknown };
    try {
      const parsed: unknown = JSON.parse(readFileSync(pkgFile, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('expected JSON object');
      }
      manifest = parsed as { name?: unknown; version?: unknown };
    } catch (err) {
      const msg = String(err instanceof Error ? err.message : err);
      throw new Error(`invalid package.json: ${msg}`);
    }
    if (!pkgName && typeof manifest.name === 'string') pkgName = manifest.name.trim();
    if (!targetVersion && typeof manifest.version === 'string') {
      targetVersion = manifest.version.trim();
    }
    if (!targetVersion && !pkgSelector) {
      throw new Error(
        'root package.json has no version; pass --pkg <dir-or-name> (or explicit --package and --version)',
      );
    }
  }

  if (!pkgName) throw new Error('package name is empty');
  if (!targetVersion) throw new Error('target version is empty');
  return { pkgName, targetVersion };
}

/** 运行 npm 版本轮询。 */
async function main(): Promise<void> {
  const npmBin = process.env.NPM_BIN || 'npm';
  let interval = 10;
  let timeout = 300;
  let maxErrors = 5;
  let pkgSelector = '';
  let pkgName = '';
  let targetVersion = '';

  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--pkg') {
      const value = args[i + 1];
      if (!value) die('--pkg requires a value');
      pkgSelector = value;
      i += 1;
    } else if (arg === '--package') {
      const value = args[i + 1];
      if (!value) die('--package requires a value');
      pkgName = value;
      i += 1;
    } else if (arg === '--version') {
      const value = args[i + 1];
      if (!value) die('--version requires a value');
      targetVersion = value;
      i += 1;
    } else if (arg === '--interval') {
      const value = args[i + 1];
      if (!value) die('--interval requires a value');
      interval = parsePositiveInt(value, '--interval');
      i += 1;
    } else if (arg === '--timeout') {
      const value = args[i + 1];
      if (!value) die('--timeout requires a value');
      timeout = parsePositiveInt(value, '--timeout');
      i += 1;
    } else if (arg === '--max-errors') {
      const value = args[i + 1];
      if (!value) die('--max-errors requires a value');
      maxErrors = parsePositiveInt(value, '--max-errors');
      i += 1;
    } else if (arg === '-h' || arg === '--help') {
      process.stdout.write(`${HELP}\n`);
      return;
    } else if (arg.startsWith('-')) {
      die(`unknown argument: ${arg}`);
    } else {
      die(`unexpected argument: ${arg}`);
    }
  }

  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
  try {
    const resolved = resolveWaitTarget({ rootDir, pkgSelector, pkgName, targetVersion });
    pkgName = resolved.pkgName;
    targetVersion = resolved.targetVersion;
  } catch (err) {
    die(err instanceof Error ? err.message : String(err));
  }

  process.stdout.write(
    `[wait-npm-version] waiting for ${pkgName}@${targetVersion} (interval=${interval}s, timeout=${timeout}s)\n`,
  );

  const startMs = Date.now();
  let prevVersion = '';
  let lastVersion = '';
  let errors = 0;

  while (true) {
    const elapsedSec = Math.floor((Date.now() - startMs) / 1000);
    if (elapsedSec >= timeout) {
      if (lastVersion) {
        process.stdout.write(
          `[wait-npm-version] TIMEOUT: ${pkgName} expected ${targetVersion}, last=${lastVersion} after ${timeout}s\n`,
        );
      } else {
        process.stdout.write(
          `[wait-npm-version] TIMEOUT: ${pkgName} expected ${targetVersion}, no version observed after ${timeout}s\n`,
        );
      }
      process.exit(1);
    }

    const res = runNpm(npmBin, ['view', pkgName, 'version']);
    const current =
      res.stdout
        .replace(/\r/g, '')
        .split('\n')
        .map((s) => s.trim())
        .find(Boolean) ?? '';

    if (res.status !== 0 || !current) {
      const errMsg = res.stderr.split(/\r?\n/)[0]?.trim() || 'empty response';
      errors += 1;
      if (errors === 1) {
        process.stderr.write(`[wait-npm-version] query failed, retrying: ${errMsg}\n`);
      }
      if (errors >= maxErrors) {
        die(`aborted after ${maxErrors} consecutive query errors: ${errMsg}`);
      }
    } else {
      errors = 0;
      lastVersion = current;
      if (current === targetVersion) {
        process.stdout.write(`[wait-npm-version] MATCH: ${pkgName}@${current}\n`);
        process.exit(0);
      }
      if (current !== prevVersion) {
        process.stdout.write(`[wait-npm-version] current=${current}\n`);
        prevVersion = current;
      }
    }

    const remainingSec = timeout - Math.floor((Date.now() - startMs) / 1000);
    if (remainingSec <= 0) continue;
    await delay(Math.min(remainingSec, interval) * 1000);
  }
}

if (isMainEntry(import.meta.url)) {
  await main();
}
