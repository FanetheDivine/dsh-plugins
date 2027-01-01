#!/usr/bin/env node
// 真机测试浏览器驱动：基于通用 browser-ops 执行 git-gui 前端用例（C1–C2）。
import {
  DEFAULT_GUI_LABELS,
  launchBrowserSession,
  openPackageDetail,
  parseRdtCliArgs,
} from '../../../.agents/skills/real-device-test/scripts/browser-ops.ts';

/** 帮助文本。 */
const HELP = [
  '使用 Playwright 驱动 Chrome 对隔离 GUI 执行 git-gui 前端真机用例（C1–C2），结果写入 browser-results.json。',
  '用法: node packages/git-gui/rdt/browser-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_HEADLESS=0 时显示浏览器窗口。',
].join('\n');

/** 运行前端真机用例。 */
async function main(): Promise<void> {
  const { stateFile, state, profileOpt } = parseRdtCliArgs(process.argv.slice(2), HELP);
  const session = await launchBrowserSession(state, stateFile, {
    ...(profileOpt ? { profileOpt } : {}),
  });
  const { page, plugin } = session;

  try {
    await session.check('C1 插件页：被测插件已安装且启用', async () => {
      const detail = await openPackageDetail(page, plugin);
      await page
        .getByText(new RegExp(DEFAULT_GUI_LABELS.installed.join('|')))
        .first()
        .waitFor({ timeout: 60_000 });
      const toggle = detail.getByRole('switch');
      if (!(await toggle.count())) throw new Error(`${plugin} 没有启用开关`);
      const enabled = (await toggle.first().getAttribute('aria-checked')) === 'true';
      await session.screenshot('c1-plugins.png');
      if (!enabled) throw new Error(`${plugin} 的启用开关为关闭状态`);
      return { plugin, listed: true, enabled };
    });

    await session.check('C2 浏览器控制台与页面零报错', async () => session.assertZeroErrors());
  } finally {
    await session.finish();
  }
}

await main();
