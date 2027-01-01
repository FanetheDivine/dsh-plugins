#!/usr/bin/env node
// 隔离 GUI 启动脚本：读取状态 JSON，默认复用健康存活的同轮隔离 GUI，否则注入包声明的 extraEnv 并在后台启动 GUI。
import { spawn } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import {
  assertIsolationInvariants,
  parseGuiLog,
  readRdtState,
  resolveIsolatedDshEntry,
  resolveStateTarget,
  runHostCmd,
  shouldReuseRunningGui,
  toSlashPath,
  writeRdtState,
} from './rdt-lib.ts';

const HELP = [
  '在后台启动隔离 profile 的 GUI，默认复用同状态文件健康存活的实例；传入 --restart 时先停止旧实例再重启。',
  '用法: node .agents/skills/real-device-test/scripts/gui-up.ts [--profile <名称> | --state <路径>] [--port <端口>] [--restart] [--json]',
].join('\n');

function isPortInUse(port: number): Promise<boolean> {
  return new Promise((resolvePromise) => {
    const srv = net.createServer();
    srv.once('error', () => resolvePromise(true));
    srv.once('listening', () => srv.close(() => resolvePromise(false)));
    srv.listen(port, '127.0.0.1');
  });
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readExistingPid(pidFile: string, stateGuiPid: number | undefined): number | undefined {
  if (existsSync(pidFile)) {
    const raw = readFileSync(pidFile, 'utf8').trim();
    if (/^[1-9][0-9]*$/.test(raw)) return Number.parseInt(raw, 10);
  }
  return stateGuiPid;
}

async function isGuiReachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(3000) });
    return res.status === 200 || res.status === 303;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  let stateOpt: string | undefined;
  let profileOpt: string | undefined;
  let portOpt = process.env.RDT_GUI_PORT ?? '0';
  let restart = false;
  let jsonMode = false;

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
    } else if (arg === '--port') {
      const value = args[i + 1];
      if (!value) {
        process.stderr.write('错误：--port 需要参数\n');
        process.exit(1);
      }
      portOpt = value;
      i += 1;
    } else if (arg === '--restart') {
      restart = true;
    } else if (arg === '--json') {
      jsonMode = true;
    } else if (arg === '-h' || arg === '--help') {
      process.stdout.write(`${HELP}\n`);
      return;
    } else {
      process.stderr.write(`错误：未知参数 ${arg}（使用 --help 查看用法）\n`);
      process.exit(1);
    }
  }

  const stateFile = resolveStateTarget({ state: stateOpt, profile: profileOpt });
  const displayStateFile = toSlashPath(stateFile);
  const state = readRdtState(stateFile);
  assertIsolationInvariants({
    dshHome: state.dshHome,
    repo: state.repo,
    workspace: state.workspace,
    hostCache: state.hostCache,
    primaryRepo: state.primaryRepo,
  });

  if (!/^(0|[1-9][0-9]*)$/.test(portOpt)) {
    process.stderr.write(`错误：非法端口 ${portOpt}\n`);
    process.exit(1);
  }
  let port = Number.parseInt(portOpt, 10);
  if (port > 65535) {
    process.stderr.write(`错误：端口超出范围 (0-65535)：${portOpt}\n`);
    process.exit(1);
  }

  const entryPath = resolveIsolatedDshEntry(state.dshPkg);
  const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
  const guiDownScript = path.join(scriptsDir, 'gui-down.ts');
  const pdir = state.profileDir;
  const pidFile = path.join(pdir, 'gui.pid');
  const logFile = path.join(pdir, 'gui-run.log');

  const existingPid = readExistingPid(pidFile, state.guiPid);
  const alive = existingPid !== undefined && isAlive(existingPid);
  const reachable = alive && state.guiUrl ? await isGuiReachable(state.guiUrl) : false;
  if (
    shouldReuseRunningGui({
      restart,
      requestedPort: port,
      existingPid,
      stateGuiPort: state.guiPort,
      stateGuiUrl: state.guiUrl,
      alive,
      reachable,
    })
  ) {
    const reusedState =
      state.guiPid === existingPid ? state : { ...state, guiPid: existingPid as number };
    if (reusedState !== state) writeRdtState(stateFile, reusedState);
    if (jsonMode) {
      process.stdout.write(
        `${JSON.stringify({ stateFile: displayStateFile, reused: true, ...reusedState })}\n`,
      );
      return;
    }
    process.stdout.write(
      `复用运行中的隔离 GUI：pid=${String(existingPid)} port=${String(state.guiPort)} url=${String(state.guiUrl)}\nSTATE_FILE=${displayStateFile}\n`,
    );
    return;
  }

  if (existsSync(pidFile) || state.guiPid) {
    const downRes = runHostCmd(process.execPath, [guiDownScript, '--state', stateFile]);
    if (downRes.status !== 0) {
      process.stderr.write(
        `错误：停止旧隔离 GUI 失败，拒绝启动新实例：${downRes.stderr || downRes.stdout}\n`,
      );
      process.exit(1);
    }
  }

  if (port !== 0 && (await isPortInUse(port))) {
    port = 0;
  }

  rmSync(logFile, { force: true });
  rmSync(pidFile, { force: true });

  const hostBinDir = path.resolve(path.dirname(state.dshPkg), '..', '..', '.bin');
  const childEnv: NodeJS.ProcessEnv = {
    ...(state.extraEnv ?? {}),
    ...process.env,
    PATH: `${hostBinDir}${path.delimiter}${process.env.PATH ?? ''}`,
    DSH_HOME: state.dshHome,
    DSH_TELEMETRY_DISABLED: '1',
    RDT_DSH_PKG: state.dshPkg,
    RDT_PROFILE: state.profile,
    RDT_PROFILE_DIR: state.profileDir,
    RDT_STATE_FILE: stateFile,
  };

  const fd = openSync(logFile, 'w');
  const child = spawn(
    process.execPath,
    [entryPath, '--profile', state.profile, '--no-open', '--port', String(port)],
    {
      cwd: pdir,
      env: childEnv,
      detached: true,
      stdio: ['ignore', fd, fd],
    },
  );
  child.unref();
  closeSync(fd);

  const guiPid = child.pid;
  if (!guiPid) {
    process.stderr.write('错误：未能获取隔离 GUI 子进程 PID\n');
    process.exit(1);
  }
  writeFileSync(pidFile, `${guiPid}\n`, 'utf8');

  const cleanupOnFail = (): void => {
    runHostCmd(process.execPath, [guiDownScript, '--state', stateFile]);
  };

  const waitRaw = process.env.RDT_GUI_WAIT ?? '90';
  const waitSec = /^[1-9][0-9]*$/.test(waitRaw) ? Number.parseInt(waitRaw, 10) : 90;
  for (let i = 0; i < waitSec; i += 1) {
    const raw = existsSync(logFile) ? readFileSync(logFile, 'utf8') : '';
    if (/http:\/\/127\.0\.0\.1:\d+/.test(raw)) break;
    if (!isAlive(guiPid)) break;
    await delay(1000);
  }

  const parsed = parseGuiLog(existsSync(logFile) ? readFileSync(logFile, 'utf8') : '');
  if (!parsed.token && !parsed.url) {
    process.stderr.write(`GUI 启动失败，查看 ${logFile}\n`);
    cleanupOnFail();
    process.exit(1);
  }

  let actualPort = parsed.port ? Number.parseInt(parsed.port, 10) : 0;
  if (!actualPort) {
    if (port === 0) {
      process.stderr.write(`无法从日志确定 GUI 端口，查看 ${logFile}\n`);
      cleanupOnFail();
      process.exit(1);
    }
    actualPort = port;
  }
  const guiUrl = parsed.url || `http://127.0.0.1:${actualPort}/?token=${parsed.token}`;

  const updated = {
    ...state,
    guiPid,
    guiPort: actualPort,
    guiToken: parsed.token,
    guiUrl,
  };
  writeRdtState(stateFile, updated);

  if (jsonMode) {
    process.stdout.write(
      `${JSON.stringify({ stateFile: displayStateFile, reused: false, ...updated })}\n`,
    );
    return;
  }
  process.stdout.write(
    `隔离 GUI 已启动：pid=${guiPid} port=${actualPort} url=${guiUrl}\nSTATE_FILE=${displayStateFile}\n`,
  );
}

await main();
