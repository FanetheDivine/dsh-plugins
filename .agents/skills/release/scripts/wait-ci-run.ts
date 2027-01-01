#!/usr/bin/env node
// GitHub Actions 工作流轮询脚本：克制输出等待指定 workflow run 完成，支持 WORKTREE_GH 测试桩覆盖。
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

/** 帮助文本。 */
const HELP = [
  'Wait for a GitHub Actions workflow run to complete with restrained output.',
  '',
  'Usage: node .agents/skills/release/scripts/wait-ci-run.ts [--interval SEC] [--max-errors N] <run-id>',
  '',
  'Exits 0 on success/skipped/neutral, non-zero otherwise. WORKTREE_GH overrides gh.',
].join('\n');

/** 输出错误并以 1 退出。 */
function die(message: string): never {
  process.stderr.write(`ERROR: [wait-ci-run] ${message}\n`);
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

/** 若 Windows .cmd 属于标准 Node CLI shim，直接解析目标 JS 入口绕过 cmd.exe。 */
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

/** 跨平台调用 gh 或测试桩。 */
function runGh(
  gh: string,
  args: readonly string[],
): { status: number; stdout: string; stderr: string } {
  const opts = { encoding: 'utf8' as const, maxBuffer: 10 * 1024 * 1024 };
  const isLocalPath = gh.includes('/') || gh.includes('\\') || /\.(ts|mts|js|mjs|cjs)$/i.test(gh);

  if (isLocalPath && isExistingFile(gh)) {
    const resolved = path.resolve(gh);
    const ext = path.extname(resolved).toLowerCase();
    if (ext === '.ts' || ext === '.mts' || ext === '.js' || ext === '.mjs' || ext === '.cjs') {
      const r = spawnSync(process.execPath, [resolved, ...args], opts);
      return {
        status: r.status ?? 1,
        stdout: r.stdout ?? '',
        stderr: r.stderr || r.error?.message || '',
      };
    }
    const head = readShebang(resolved);
    if (head.startsWith('#!') && head.includes('node')) {
      const r = spawnSync(process.execPath, [resolved, ...args], opts);
      return {
        status: r.status ?? 1,
        stdout: r.stdout ?? '',
        stderr: r.stderr || r.error?.message || '',
      };
    }
    if (process.platform === 'win32' && head.startsWith('#!') && /\b(ba)?sh\b/.test(head)) {
      const r = spawnSync('bash', [resolved, ...args], opts);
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
    if (/\.(cmd|bat)$/i.test(gh)) {
      const entry = resolveNodeCliFromCmdShim(gh);
      if (!entry) return runViaCmd(gh);
      const r = spawnSync(process.execPath, [entry, ...args], opts);
      return {
        status: r.status ?? 1,
        stdout: r.stdout ?? '',
        stderr: r.stderr || r.error?.message || '',
      };
    }
    const first = spawnSync(gh, [...args], opts);
    if (!first.error) {
      return { status: first.status ?? 1, stdout: first.stdout ?? '', stderr: first.stderr ?? '' };
    }
    const shim = findWindowsBatchShim(gh);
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

  const res = spawnSync(gh, [...args], opts);
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? '',
    stderr: res.stderr || res.error?.message || '',
  };
}

/** 运行 workflow 轮询。 */
async function main(): Promise<void> {
  const gh = process.env.WORKTREE_GH || 'gh';
  let interval = 15;
  let maxErrors = 5;
  let runId = '';

  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--interval') {
      const value = args[i + 1];
      if (!value) die('--interval requires a value');
      interval = parsePositiveInt(value, '--interval');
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
      if (runId) die(`unexpected argument: ${arg}`);
      runId = arg;
    }
  }

  if (!runId) die('workflow run id is required');

  process.stdout.write(`[wait-ci-run] waiting for run #${runId} (interval=${interval}s)\n`);

  let prevSig = '';
  let errors = 0;

  while (true) {
    const res = runGh(gh, ['run', 'view', runId, '--json', 'status,conclusion,name,url']);
    if (res.status !== 0) {
      const errMsg = res.stderr.split(/\r?\n/)[0]?.trim() || `exit ${res.status}`;
      errors += 1;
      if (errors === 1) {
        process.stderr.write(`[wait-ci-run] query failed, retrying: ${errMsg}\n`);
      }
      if (errors >= maxErrors) {
        die(`aborted after ${maxErrors} consecutive query errors: ${errMsg}`);
      }
      await delay(interval * 1000);
      continue;
    }

    let doc: { status?: unknown; conclusion?: unknown; name?: unknown; url?: unknown };
    try {
      const parsed: unknown = JSON.parse(res.stdout);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('expected JSON object');
      }
      doc = parsed as {
        status?: unknown;
        conclusion?: unknown;
        name?: unknown;
        url?: unknown;
      };
    } catch (err) {
      const msg = String(err instanceof Error ? err.message : err).replace(/[\r\n]+/g, ' ');
      errors += 1;
      if (errors === 1) {
        process.stderr.write(`[wait-ci-run] invalid response, retrying: ${msg}\n`);
      }
      if (errors >= maxErrors) {
        die(`aborted after ${maxErrors} consecutive parse errors: ${msg}`);
      }
      await delay(interval * 1000);
      continue;
    }

    const name = String(doc.name ?? 'workflow');
    const status = String(doc.status ?? 'unknown');
    const conclusion = String(doc.conclusion ?? '');
    const urlSuffix = doc.url ? ` ${String(doc.url)}` : '';

    if (status === 'completed') {
      const ok = conclusion === 'success' || conclusion === 'skipped' || conclusion === 'neutral';
      if (ok) {
        process.stdout.write(`[wait-ci-run] PASS: ${name} (${conclusion})${urlSuffix}\n`);
        process.exit(0);
      }
      process.stdout.write(
        `[wait-ci-run] FAILED: ${name} (${conclusion || 'unknown'})${urlSuffix}\n`,
      );
      process.exit(1);
    }

    errors = 0;
    const sig = `${name}|${status}`;
    if (sig !== prevSig) {
      process.stdout.write(`[wait-ci-run] ${name}: ${status}\n`);
      prevSig = sig;
    }

    await delay(interval * 1000);
  }
}

await main();
