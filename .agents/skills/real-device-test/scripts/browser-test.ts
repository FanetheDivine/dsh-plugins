#!/usr/bin/env node
// 真机测试前端统一分发入口：按 rdt-state.json 定位目标包的 packages/<pkg>/rdt/browser-test.ts 并透传全部参数执行。
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

import { readRdtState, resolveStateTarget } from './rdt-lib.ts';

const HELP = [
  '按隔离状态文件分发执行目标插件包的浏览器真机用例（packages/<pkg>/rdt/browser-test.ts）。',
  '用法: node .agents/skills/real-device-test/scripts/browser-test.ts [--profile <名称> | --state <路径>] [包脚本附加参数...]',
].join('\n');

function extractStateTarget(args: readonly string[]): string {
  let stateOpt: string | undefined;
  let profileOpt: string | undefined;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--state') {
      stateOpt = args[i + 1];
      i += 1;
    } else if (arg === '--profile') {
      profileOpt = args[i + 1];
      i += 1;
    }
  }
  return resolveStateTarget({ state: stateOpt, profile: profileOpt });
}

function main(): void {
  const args = process.argv.slice(2);
  if (args.includes('-h') || args.includes('--help')) {
    process.stdout.write(`${HELP}\n`);
    return;
  }
  const stateFile = extractStateTarget(args);
  const state = readRdtState(stateFile);
  const targetScript = path.join(state.pkgDir, 'rdt', 'browser-test.ts');
  if (!existsSync(targetScript)) {
    process.stderr.write(`错误：目标包缺少前端真机脚本 (${targetScript})\n`);
    process.exit(1);
  }
  const res = spawnSync(process.execPath, [targetScript, ...args], {
    cwd: state.repo,
    stdio: 'inherit',
  });
  process.exit(res.status ?? 1);
}

main();
