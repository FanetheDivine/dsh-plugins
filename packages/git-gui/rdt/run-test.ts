#!/usr/bin/env node
// 真机测试后端驱动：基于通用 session-ops 验证 dsh-plugin-git-gui 隔离装载与产物一致（A1）。
import {
  assertPluginDistAligned,
  bootIsolatedRuntime,
  createRdtTestRunner,
  parseRdtCliArgs,
} from '../../../.agents/skills/real-device-test/scripts/session-ops.ts';

/** 帮助文本。 */
const HELP = [
  '在隔离真实宿主中运行 git-gui 后端真机用例（A1），结果写入 profile 目录的 results.json。',
  '用法: node packages/git-gui/rdt/run-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_KEEPALIVE=1 时结束后保留运行时。',
].join('\n');

/** 运行后端真机测试。 */
async function main(): Promise<void> {
  const { stateFile, state } = parseRdtCliArgs(process.argv.slice(2), HELP);
  const handle = await bootIsolatedRuntime(state, stateFile);
  const runner = createRdtTestRunner(state.profileDir, 'results.json');

  try {
    await runner.check('A1 隔离环境、版本对齐、插件装载与仓库 dist 一致', async () =>
      assertPluginDistAligned(handle),
    );

    const summary = runner.writeResults();
    console.log('RDT_DONE', JSON.stringify({ pass: summary.pass, fail: summary.fail }));
    if (process.env.RDT_KEEPALIVE === '1') {
      console.log('RDT_KEEPALIVE');
    } else {
      await handle.shutdown(summary.fail ? 1 : 0);
    }
  } catch (err) {
    console.error(err);
    runner.recordFatal(err);
    runner.writeResults();
    await handle.shutdown(1);
  }
}

await main();
