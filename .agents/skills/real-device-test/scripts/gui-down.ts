#!/usr/bin/env node
// 隔离 GUI 停止与清理脚本：按状态 JSON 与 gui.pid 精确停止本次真机测试 GUI 进程树，--clean 时复核隔离不变量并删除 runRoot。
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import {
  assertCleanableRunRoot,
  assertIsolationInvariants,
  readRdtState,
  resolveRealPathWithAncestors,
  resolveStateTarget,
  runHostCmd,
  writeRdtState,
} from './rdt-lib.ts';

/** 帮助文本。 */
const HELP = [
  '按隔离状态文件精确停止本次真机测试启动的 GUI 进程，可选 --clean 安全删除整个隔离运行目录。',
  '用法: node .agents/skills/real-device-test/scripts/gui-down.ts [--profile <名称> | --state <路径>] [--clean]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE。',
].join('\n');

/** 检测指定进程号是否存活。 */
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** 终止指定进程树（Windows 使用 taskkill /F /T，POSIX 优先向 detached 进程组 -pid 发信号）。 */
function killTree(pid: number, force: boolean): void {
  if (process.platform === 'win32') {
    runHostCmd('taskkill', ['/F', '/T', '/PID', String(pid)]);
    return;
  }
  const sig = force ? 'SIGKILL' : 'SIGTERM';
  try {
    process.kill(-pid, sig);
    return;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'ESRCH') return;
  }
  try {
    process.kill(pid, sig);
  } catch {
    // 进程已退出时忽略
  }
}

/** 停止隔离 GUI 并按需清理整个隔离运行目录。 */
async function main(): Promise<void> {
  let stateOpt: string | undefined;
  let profileOpt: string | undefined;
  let clean = false;

  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--state') {
      const value = args[i + 1];
      if (!value?.trim()) {
        process.stderr.write('错误：--state 需要参数\n');
        process.exit(1);
      }
      stateOpt = value;
      i += 1;
    } else if (arg === '--profile') {
      const value = args[i + 1];
      if (!value?.trim()) {
        process.stderr.write('错误：--profile 需要参数\n');
        process.exit(1);
      }
      profileOpt = value;
      i += 1;
    } else if (arg === '--clean') {
      clean = true;
    } else if (arg === '-h' || arg === '--help') {
      process.stdout.write(`${HELP}\n`);
      return;
    } else {
      process.stderr.write(`错误：未知参数 ${arg}（使用 --help 查看用法）\n`);
      process.exit(1);
    }
  }

  const stateFile = resolveStateTarget({ state: stateOpt, profile: profileOpt });
  const state = readRdtState(stateFile);
  assertIsolationInvariants({
    dshHome: state.dshHome,
    repo: state.repo,
    workspace: state.workspace,
    hostCache: state.hostCache,
    primaryRepo: state.primaryRepo,
  });

  const pidFile = path.join(state.profileDir, 'gui.pid');
  let pid: number | undefined;
  if (existsSync(pidFile)) {
    const raw = readFileSync(pidFile, 'utf8').trim();
    if (!/^[1-9][0-9]*$/.test(raw)) {
      process.stderr.write(`错误：${pidFile} 内容不是合法 PID：${raw}\n`);
      process.exit(1);
    }
    pid = Number.parseInt(raw, 10);
  } else if (state.guiPid) {
    pid = state.guiPid;
  }

  if (pid === undefined) {
    console.log(`未找到 ${pidFile}，无需停止`);
  } else {
    if (isAlive(pid)) {
      killTree(pid, false);
      for (let i = 0; i < 5; i += 1) {
        if (!isAlive(pid)) break;
        await delay(1000);
      }
      if (isAlive(pid)) {
        killTree(pid, true);
        await delay(1000);
      }
      if (isAlive(pid)) {
        process.stderr.write(`错误：未能停止隔离测试 GUI 进程 ${pid}\n`);
        process.exit(1);
      }
    }
    rmSync(pidFile, { force: true });
    console.log(`已停止隔离测试 GUI 进程 ${pid}`);
  }

  if (clean) {
    const realCwd = resolveRealPathWithAncestors(process.cwd());
    const realRunRoot = resolveRealPathWithAncestors(state.runRoot);
    const gitTop = runHostCmd('git', ['rev-parse', '--show-toplevel']);
    const gitCommon = runHostCmd('git', ['rev-parse', '--git-common-dir']);
    assertCleanableRunRoot({
      runRoot: realRunRoot,
      dshHome: resolveRealPathWithAncestors(state.dshHome),
      hostCache: resolveRealPathWithAncestors(state.hostCache),
      tmpDir: resolveRealPathWithAncestors(tmpdir()),
      homeDir: resolveRealPathWithAncestors(homedir()),
      repo: resolveRealPathWithAncestors(state.repo),
      ...(state.primaryRepo
        ? { primaryRepo: resolveRealPathWithAncestors(state.primaryRepo) }
        : {}),
      cwd: realCwd,
      ...(gitTop.status === 0 && gitTop.stdout.trim()
        ? { gitTop: resolveRealPathWithAncestors(gitTop.stdout.trim()) }
        : {}),
      ...(gitCommon.status === 0 && gitCommon.stdout.trim()
        ? {
            gitCommon: resolveRealPathWithAncestors(path.resolve(realCwd, gitCommon.stdout.trim())),
          }
        : {}),
    });
    rmSync(realRunRoot, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 500,
    });
    // 若自定义 --state 路径位于 runRoot 之外，同步移除
    if (existsSync(stateFile)) {
      rmSync(stateFile, { force: true });
    }
    console.log(`已清理隔离运行目录 ${state.runRoot}`);
    return;
  }

  const nextState = { ...state };
  delete nextState.guiPid;
  delete nextState.guiPort;
  delete nextState.guiToken;
  delete nextState.guiUrl;
  writeRdtState(stateFile, nextState);
}

await main();
