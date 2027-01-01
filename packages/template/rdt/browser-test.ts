#!/usr/bin/env node
// 真机测试浏览器驱动：基于通用 browser-ops 执行 template 前端用例（C1–C6）。
import { readFileSync } from 'node:fs';
import path from 'node:path';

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
  '使用 Playwright 驱动 Chrome 对隔离 GUI 执行前端真机用例（C1–C6），结果写入 browser-results.json。',
  '用法: node .agents/skills/real-device-test/scripts/browser-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_HEADLESS=0 时显示浏览器窗口。',
].join('\n');

const LABELS = {
  demoToggle: ['启用 demo 工具', 'Enable the demo tool'],
  prefixLabel: ['回显前缀', 'Echo prefix'],
  invalidPrefix: [
    '前缀需要至少一个非空白字符。',
    'The prefix needs at least one non-blank character.',
  ],
} as const;

/** 运行前端真机用例。 */
async function main(): Promise<void> {
  const { stateFile, state, profileOpt } = parseRdtCliArgs(process.argv.slice(2), HELP);
  const session = await launchBrowserSession(state, stateFile, {
    ...(profileOpt ? { profileOpt } : {}),
  });
  const { page, root, plugin } = session;
  const displayNames = readPackageDisplayNames(state.pkgDir, plugin);

  try {
    await session.check('C1 对话冒烟：工具卡片与回复', async () => {
      await sendChatPrompt(page, formatMockToolCall('demo_echo', { text: 'gui' }));
      await page
        .getByText(/mock：工具返回 \[[^\]]+\]/)
        .first()
        .waitFor({ timeout: 60_000 });
      await session.screenshot('c1-reply.png');

      await expandLatestTurnTools(page);
      const text = await page.locator('body').innerText();
      if (!/demo_echo/.test(text)) throw new Error('对话中没有 demo_echo 工具卡片');
      await session.screenshot('c1-toolcard.png');
      return { reply: true, toolCard: 'demo_echo' };
    });

    await session.check('C3 前端示例：输入区下方出现示例行且可交互', async () => {
      const row = page.locator('[data-dsh-template-demo]');
      await row.waitFor({ state: 'visible', timeout: 30_000 });
      const counter = row.locator('[data-dsh-template-demo-count]');
      const before = (await counter.innerText()).trim();
      await row.getByRole('button').first().click();
      await page.waitForTimeout(500);
      const after = (await counter.innerText()).trim();
      if (before === after) throw new Error(`点击后计数未变化：${before}`);
      await session.screenshot('c3-demo-dock.png');
      return { before, after };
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

    await session.check('C4 配置页：改前缀保存后热重载生效', async () => {
      const configArea = await openRowConfig(page, plugin, displayNames);
      const toggle = await findConfigControl(configArea, LABELS.demoToggle, 'switch');
      if ((await toggle.getAttribute('aria-checked')) !== 'true') {
        throw new Error('demo 开关初始应为开');
      }
      const prefix = await findConfigControl(configArea, LABELS.prefixLabel);
      const current = await prefix.inputValue();
      const next = current === 'gui' ? 'gui2' : 'gui';
      await prefix.fill(next);
      const save = await findConfigControl(configArea, DEFAULT_GUI_LABELS.save, 'button');
      if (await save.isDisabled()) throw new Error('改前缀后保存按钮应可用');
      await save.click();

      const patch = await waitForCordisPatch(page, root, (text) =>
        text.includes(`prefix: ${next}`),
      );
      if (!patch.includes(`prefix: ${next}`)) throw new Error(`cordis.patch.yml 未写入 ${next}`);
      await session.screenshot('c4-config.png');

      await sendChatPrompt(page, formatMockToolCall('demo_echo', { text: next }), {
        newSession: true,
      });
      await page
        .getByText(`mock：工具返回 [${next}]`, { exact: false })
        .first()
        .waitFor({ timeout: 60_000 });
      await session.screenshot('c4-echo.png');
      return { prefix: next, patch: 'cordis.patch.yml' };
    });

    await session.check('C5 空白前缀被拒绝，无效草稿不写入', async () => {
      const storedPrefix = (): string => {
        const patch = readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8');
        return /^\s*prefix:\s*(.*)$/m.exec(patch)?.[1] ?? '';
      };
      const configArea = await openRowConfig(page, plugin, displayNames);
      const before = storedPrefix();
      const prefix = await findConfigControl(configArea, LABELS.prefixLabel);
      await prefix.fill('   ');
      await page.waitForTimeout(500);
      const save = await findConfigControl(configArea, DEFAULT_GUI_LABELS.save, 'button');
      if (!(await save.isDisabled())) throw new Error('空白前缀时保存按钮应禁用');
      const text = await configArea.innerText();
      const shown = LABELS.invalidPrefix.some((message) => text.includes(message));
      if (!shown) throw new Error('没有显示非法前缀提示');
      if (storedPrefix() !== before) {
        throw new Error(`空白草稿改变了配置：${before} -> ${storedPrefix()}`);
      }
      await session.screenshot('c5-invalid.png');

      await prefix.fill('rdt');
      await save.click();
      await page.waitForTimeout(2500);
      return { invalidRejected: true, restored: 'rdt' };
    });

    await session.check('C6 浏览器控制台与页面零报错', async () => session.assertZeroErrors());
  } finally {
    await session.finish();
  }
}

await main();
