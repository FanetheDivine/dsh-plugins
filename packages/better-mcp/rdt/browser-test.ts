#!/usr/bin/env node
// 真机测试浏览器驱动：基于通用 browser-ops 与 MOCK_STEP 多步编排执行 better-mcp 前端用例（C1–C5）。
import path from 'node:path';

import {
  clickLabel,
  expandLatestTurnTools,
  formatMockTurn,
  launchBrowserSession,
  parseRdtCliArgs,
  sendChatPrompt,
  waitForCordisPatch,
} from '../../../.agents/skills/real-device-test/scripts/browser-ops.ts';

/** 帮助文本。 */
const HELP = [
  '使用 Playwright 驱动 Chrome 对隔离 GUI 执行 better-mcp 前端真机用例（C1–C5），结果写入 browser-results.json。',
  '用法: node .agents/skills/real-device-test/scripts/browser-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_HEADLESS=0 时显示浏览器窗口。',
].join('\n');

const LABELS = {
  addMcp: ['新增 MCP', 'Add MCP'],
  save: ['保存', 'Save'],
  deleteMcp: ['删除', 'Delete'],
  confirmDelete: ['删除', 'Delete'],
} as const;

/** 运行前端真机用例。 */
async function main(): Promise<void> {
  const { stateFile, state, profileOpt } = parseRdtCliArgs(process.argv.slice(2), HELP);
  const session = await launchBrowserSession(state, stateFile, {
    ...(profileOpt ? { profileOpt } : {}),
  });
  const { page, root, plugin } = session;

  try {
    await session.check(
      'C1 侧栏入口直达组合包配置页（plugins.bundle.config + openBundle）',
      async () => {
        const sidebarBtn = page.locator('.better-mcp-sidebar-action').first();
        await sidebarBtn.waitFor({ state: 'visible', timeout: 30_000 });
        if ((await sidebarBtn.getAttribute('title')) !== null) {
          throw new Error('侧栏按钮不应携带原生 title 属性');
        }
        const expandedLabel = (await sidebarBtn.getAttribute('aria-label')) ?? '';
        const expectTooltip = async (side: string, trigger: () => Promise<void>): Promise<void> => {
          const started = Date.now();
          await trigger();
          const bubble = page.locator('[role="tooltip"]').first();
          await bubble.waitFor({ state: 'visible', timeout: 150 });
          const elapsed = Date.now() - started;
          const count = await page.locator('[role="tooltip"]').count();
          const text = (await bubble.textContent())?.trim();
          const actualSide = await bubble.getAttribute('data-side');
          if (elapsed > 150) throw new Error(`侧栏提示出现过慢：${elapsed}ms`);
          if (count !== 1) throw new Error(`悬停时应只显示一个提示气泡：${count}`);
          if (text !== expandedLabel) {
            throw new Error(`侧栏提示文案异常：expected=${expandedLabel}, actual=${String(text)}`);
          }
          if (actualSide !== side) {
            throw new Error(`侧栏提示方向异常：expected=${side}, actual=${String(actualSide)}`);
          }
        };
        await expectTooltip('top', () => sidebarBtn.hover());
        await page.mouse.move(0, 0);
        await page.waitForTimeout(50);
        await page.keyboard.press('Shift');
        await expectTooltip('top', () => sidebarBtn.focus());
        await sidebarBtn.click();

        const detail = page.locator(`[data-plugin-detail="${plugin}"]`);
        await detail.waitFor({ state: 'visible', timeout: 30_000 });
        const panel = detail.locator('[data-plugin-config] [data-testid="better-mcp-panel"]');
        await panel.waitFor({ state: 'visible', timeout: 30_000 });

        const toggle = detail.getByRole('switch');
        if (!(await toggle.count())) throw new Error(`${plugin} 详情页没有启用开关`);
        const enabled = (await toggle.first().getAttribute('aria-checked')) === 'true';
        await session.screenshot('c1-bundle-config.png');
        if (!enabled) throw new Error(`${plugin} 的启用开关为关闭状态`);

        const sidebarToggle = page.locator('[data-sidebar-toggle]').first();
        await sidebarToggle.click();
        await page.locator('.better-mcp-entry[data-rail="rail"]').first().waitFor({
          state: 'visible',
          timeout: 10_000,
        });
        await page.waitForTimeout(300);
        await expectTooltip('right', () => sidebarBtn.hover());
        await page.mouse.move(0, 0);
        await sidebarToggle.click();
        await page.waitForTimeout(300);
        return { plugin, directBundleConfig: true, enabled };
      },
    );

    await session.check(
      'C2 组合包配置页新增、保存并持久化 MCP 服务器到 cordis.patch.yml',
      async () => {
        const detail = page.locator(`[data-plugin-detail="${plugin}"]`);
        const panel = detail.locator('[data-plugin-config] [data-testid="better-mcp-panel"]');
        if (!(await clickLabel(panel, LABELS.addMcp))) throw new Error('找不到新增 MCP 按钮');

        const modal = page.locator('[data-testid="better-mcp-form-modal"]');
        await modal.waitFor({ state: 'visible', timeout: 15_000 });

        const mcpScript = path.join(root, 'test-mcp-server.ts').replace(/\\/g, '/');
        await modal.locator('#better-mcp-name').fill('gui_demo');
        await modal.locator('#better-mcp-description').fill('GUI RDT stdio server');
        await modal.locator('#better-mcp-command').fill(process.execPath);
        await modal.locator('#better-mcp-argsText').fill(mcpScript);

        if (!(await clickLabel(modal, LABELS.save))) throw new Error('找不到保存按钮');

        const patch = await waitForCordisPatch(page, root, (text) => text.includes('gui_demo:'));
        if (!patch.includes('gui_demo:')) throw new Error('cordis.patch.yml 未写入 gui_demo');
        await panel.getByText('gui_demo', { exact: true }).first().waitFor({ timeout: 20_000 });
        await session.screenshot('c2-server-added.png');
        return { server: 'gui_demo', persisted: true };
      },
    );

    await session.check(
      'C3 对话链路：单 turn 多步调用 mcp_manage 与 gui_demo 工具并渲染卡片',
      async () => {
        const multiStepPrompt = formatMockTurn([
          {
            kind: 'tool-calls',
            calls: [{ name: 'mcp_manage', args: { command: 'active', server: 'gui_demo' } }],
          },
          {
            kind: 'tool-calls',
            calls: [{ name: 'mcp__gui_demo__ping_mcp', args: { text: 'browser' } }],
          },
        ]);
        await sendChatPrompt(page, multiStepPrompt, { newSession: true });
        await page
          .getByText('mock：工具返回 pong:browser', { exact: false })
          .first()
          .waitFor({ timeout: 60_000 });
        await session.screenshot('c3-chat-reply.png');

        await expandLatestTurnTools(page);
        const bodyText = await page.locator('body').innerText();
        if (!/mcp_manage/.test(bodyText)) throw new Error('对话中缺少 mcp_manage 工具卡片');
        await session.screenshot('c3-toolcards.png');
        return { reply: 'pong:browser', toolCard: 'mcp_manage' };
      },
    );

    await session.check('C4 组合包配置页删除服务器并同步清理 cordis.patch.yml', async () => {
      const sidebarBtn = page.locator('.better-mcp-sidebar-action').first();
      await sidebarBtn.click();
      const detail = page.locator(`[data-plugin-detail="${plugin}"]`);
      const panel = detail.locator('[data-plugin-config] [data-testid="better-mcp-panel"]');
      await panel.getByText('gui_demo', { exact: true }).first().waitFor({ timeout: 20_000 });
      if (!(await clickLabel(panel, LABELS.deleteMcp))) throw new Error('找不到删除按钮');

      const dialog = page.locator('[data-testid="better-mcp-delete-modal"]');
      await dialog.waitFor({ state: 'visible', timeout: 10_000 });
      if (!(await clickLabel(dialog, LABELS.confirmDelete))) throw new Error('找不到确认删除按钮');

      const patch = await waitForCordisPatch(page, root, (text) => !text.includes('gui_demo:'));
      if (patch.includes('gui_demo:')) throw new Error('cordis.patch.yml 未清理 gui_demo');
      await session.screenshot('c4-server-deleted.png');
      return { deleted: 'gui_demo' };
    });

    await session.check('C5 控制台与页面零报错', async () => session.assertZeroErrors());
  } finally {
    await session.finish();
  }
}

await main();
