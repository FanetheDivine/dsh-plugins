#!/usr/bin/env node
// 真机测试浏览器驱动：基于通用 browser-ops 执行 meta-tools 前端用例（C1–C5）。
import {
  DEFAULT_GUI_LABELS,
  expandLatestTurnTools,
  findConfigControl,
  formatMockToolCall,
  launchBrowserSession,
  openPackageDetail,
  openRowConfig,
  parseRdtCliArgs,
  readPackageDisplayNames,
  sendChatPrompt,
  waitForCordisPatch,
} from '../../../.agents/skills/real-device-test/scripts/browser-ops.ts';

/** 帮助文本。 */
const HELP = [
  '使用 Playwright 驱动 Chrome 对隔离 GUI 执行 meta-tools 前端真机用例（C1–C5），结果写入 browser-results.json。',
  '用法: node .agents/skills/real-device-test/scripts/browser-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_HEADLESS=0 时显示浏览器窗口。',
].join('\n');

const WORKSPACE_LIST_LABEL = ['查看工作区', 'View workspaces'] as const;

/** 运行前端真机用例。 */
async function main(): Promise<void> {
  const { stateFile, state, profileOpt } = parseRdtCliArgs(process.argv.slice(2), HELP);
  const session = await launchBrowserSession(state, stateFile, {
    ...(profileOpt ? { profileOpt } : {}),
  });
  const { page, root, plugin } = session;
  const displayNames = readPackageDisplayNames(state.pkgDir, plugin);

  try {
    await session.check('C1 对话冒烟：调用 workspace_list 并渲染工具卡片与回复', async () => {
      await sendChatPrompt(page, formatMockToolCall('workspace_list'));
      await page
        .getByText(/mock：工具返回 [\s\S]*test-workspace/)
        .first()
        .waitFor({ timeout: 60_000 });
      await session.screenshot('c1-reply.png');

      await expandLatestTurnTools(page);
      const text = await page.locator('body').innerText();
      if (!/workspace_list/.test(text)) throw new Error('对话中没有 workspace_list 工具卡片');
      await session.screenshot('c1-toolcard.png');
      return { reply: true, toolCard: 'workspace_list' };
    });

    await session.check('C2 插件页：被测插件已安装且启用', async () => {
      const detail = await openPackageDetail(page, plugin);
      await page
        .getByText(new RegExp(DEFAULT_GUI_LABELS.installed.join('|')))
        .first()
        .waitFor({ timeout: 60_000 });
      const toggle = detail.getByRole('switch');
      if (!(await toggle.count())) throw new Error(`${plugin} 没有启用开关`);
      const enabled = (await toggle.first().getAttribute('aria-checked')) === 'true';
      await session.screenshot('c2-plugins.png');
      if (!enabled) throw new Error(`${plugin} 的启用开关为关闭状态`);
      return { plugin, listed: true, enabled };
    });

    await session.check(
      'C3 行配置页：默认模型、预设选择器与三组 14 个工具开关正常渲染',
      async () => {
        const configArea = await openRowConfig(page, plugin, displayNames);
        await configArea
          .locator('[data-dsh-meta-tools-model="default"]')
          .waitFor({ state: 'visible', timeout: 20_000 });
        await configArea
          .locator('[data-dsh-meta-tools-preset="default"]')
          .waitFor({ state: 'visible', timeout: 20_000 });
        for (const group of ['sessionModel', 'workspace', 'sessionRead', 'sessionManage']) {
          await configArea
            .locator(`[data-dsh-meta-tools-group="${group}"]`)
            .waitFor({ state: 'visible', timeout: 10_000 });
        }
        const toolRows = await configArea.locator('[data-dsh-meta-tools-config]').count();
        if (toolRows !== 14) throw new Error(`应渲染 14 个工具开关行，实际 ${toolRows}`);
        await session.screenshot('c3-config.png');
        return { groups: 4, toolRows };
      },
    );

    await session.check(
      'C4 配置页：切换 workspace_list 开关保存写入 cordis.patch.yml 并还原',
      async () => {
        const configArea = await openRowConfig(page, plugin, displayNames);
        const toggle = await findConfigControl(configArea, WORKSPACE_LIST_LABEL, 'switch');
        if ((await toggle.getAttribute('aria-checked')) !== 'true') {
          throw new Error('workspace_list 开关初始应为开');
        }
        await toggle.click();
        const save = await findConfigControl(configArea, DEFAULT_GUI_LABELS.save, 'button');
        if (await save.isDisabled()) throw new Error('修改开关后保存按钮应可用');
        await save.click();

        const savedPatch = await waitForCordisPatch(page, root, (text) =>
          /workspace_list:\s*false/.test(text),
        );
        if (!/workspace_list:\s*false/.test(savedPatch)) {
          throw new Error('cordis.patch.yml 未写入 workspace_list: false');
        }
        await session.screenshot('c4-saved-off.png');

        await toggle.click();
        await save.click();
        const restoredPatch = await waitForCordisPatch(
          page,
          root,
          (text) => !/workspace_list:\s*false/.test(text),
        );
        if (/workspace_list:\s*false/.test(restoredPatch)) {
          throw new Error('workspace_list 开关还原后未写入 cordis.patch.yml');
        }
        return { savedOff: true, restored: true };
      },
    );

    await session.check('C5 浏览器控制台与页面零报错', async () => session.assertZeroErrors());
  } finally {
    await session.finish();
  }
}

await main();
