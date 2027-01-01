#!/usr/bin/env node
// 真机测试浏览器驱动：读取隔离状态 JSON，用 Playwright 驱动无头 Chrome 执行 C1-C5 前端用例与控制台零报错检查。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Locator, type Page } from 'playwright';

import {
  assertIsolationInvariants,
  readRdtState,
  resolveStateTarget,
  toSlashPath,
} from '../../../.agents/skills/real-device-test/scripts/rdt-lib.ts';

/** 帮助文本。 */
const HELP = [
  '使用 Playwright 驱动 Chrome 对隔离 GUI 执行前端真机用例（C1–C5），结果写入 browser-results.json。',
  '用法: node .agents/skills/real-device-test/scripts/browser-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_HEADLESS=0 时显示浏览器窗口。',
].join('\n');

/** GUI 中英文标签映射。 */
const LABELS = {
  welcome: ['继续', 'Continue'],
  workspace: ['选择工作区', 'Choose workspace'],
  send: ['发送消息', 'Send message'],
  newSession: ['新建会话', 'New session'],
  turn: /已完成|Completed/,
  toolGroup: ['已调用工具', 'Called tools'],
  addMcp: ['新增 MCP', 'Add MCP'],
  save: ['保存', 'Save'],
  deleteMcp: ['删除', 'Delete'],
  confirmDelete: ['删除', 'Delete'],
} as const;

/** 关闭可能出现的欢迎弹窗。 */
async function dismissWelcome(page: Page): Promise<boolean> {
  for (const name of LABELS.welcome) {
    const btn = page.getByRole('button', { name, exact: true });
    if (await btn.count()) {
      await btn.first().click();
      await page.waitForTimeout(1200);
      return true;
    }
  }
  return false;
}

/** 获取消息输入框定位器。 */
function composer(page: Page): Locator {
  return page.locator('textarea, [contenteditable="true"]').first();
}

/** 按中英文标签依次尝试点击容器内的按钮。 */
async function clickLabel(
  scope: Page | Locator,
  names: readonly string[],
  exact = true,
): Promise<boolean> {
  for (const name of names) {
    const btn = scope.getByRole('button', { name, exact });
    if (await btn.count()) {
      await btn.first().click();
      return true;
    }
  }
  return false;
}

/** 运行前端真机用例。 */
async function main(): Promise<void> {
  let stateOpt: string | undefined;
  let profileOpt: string | undefined;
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

  const url = state.guiUrl;
  if (!url) {
    const targetFlag = profileOpt
      ? `--profile ${state.profile}`
      : `--state "${toSlashPath(stateFile)}"`;
    throw new Error(
      `状态文件缺少 guiUrl：请先运行 node .agents/skills/real-device-test/scripts/gui-up.ts ${targetFlag} 启动隔离 GUI`,
    );
  }

  const root = state.profileDir;
  const plugin = state.plugin;
  const shots = process.env.RDT_SHOTS ?? path.join(root, 'shots');
  mkdirSync(shots, { recursive: true });

  const results: { label: string; status: 'PASS' | 'FAIL'; detail?: unknown; error?: string }[] =
    [];
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  const check = async (label: string, fn: () => Promise<unknown>): Promise<void> => {
    try {
      const detail = await fn();
      results.push({ label, status: 'PASS', detail });
      console.log('PASS', label, JSON.stringify(detail ?? {}));
    } catch (err) {
      const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
      results.push({ label, status: 'FAIL', error: message });
      console.error('FAIL', label, message);
    }
  };

  const browser = await chromium.launch({
    channel: 'chrome',
    headless: process.env.RDT_HEADLESS !== '0',
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err?.stack ?? String(err));
  });

  try {
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded' });
    if (resp?.status() !== 200) throw new Error(`打开 GUI 失败：HTTP ${String(resp?.status())}`);
    await page.waitForTimeout(5000);
    const dismissed = await dismissWelcome(page);
    console.log('GUI 已加载', JSON.stringify({ welcome: dismissed }));

    await check('C1 侧栏入口直达组合包配置页（plugins.bundle.config + openBundle）', async () => {
      const sidebarBtn = page.locator('.better-mcp-sidebar-action').first();
      await sidebarBtn.waitFor({ state: 'visible', timeout: 30000 });
      await sidebarBtn.click();

      const detail = page.locator(`[data-plugin-detail="${plugin}"]`);
      await detail.waitFor({ state: 'visible', timeout: 30000 });
      const panel = detail.locator('[data-plugin-config] [data-testid="better-mcp-panel"]');
      await panel.waitFor({ state: 'visible', timeout: 30000 });

      const toggle = detail.getByRole('switch').first();
      const enabled = (await toggle.getAttribute('aria-checked')) === 'true';
      if (!enabled) throw new Error(`${plugin} 的启用开关为关闭状态`);

      await page.screenshot({ path: path.join(shots, 'c1-bundle-config.png'), fullPage: true });
      return { plugin, directBundleConfig: true, enabled };
    });

    await check('C2 组合包配置页新增、保存并持久化 MCP 服务器到 cordis.patch.yml', async () => {
      const detail = page.locator(`[data-plugin-detail="${plugin}"]`);
      const panel = detail.locator('[data-plugin-config] [data-testid="better-mcp-panel"]');
      if (!(await clickLabel(panel, LABELS.addMcp))) {
        throw new Error('找不到新增 MCP 按钮');
      }
      const modal = page.locator('[data-testid="better-mcp-form-modal"]');
      await modal.waitFor({ state: 'visible', timeout: 15000 });

      const mcpScript = path.join(root, 'test-mcp-server.ts').replace(/\\/g, '/');
      await modal.locator('#better-mcp-name').fill('gui_demo');
      await modal.locator('#better-mcp-description').fill('GUI RDT stdio server');
      await modal.locator('#better-mcp-command').fill(process.execPath);
      await modal.locator('#better-mcp-argsText').fill(mcpScript);

      if (!(await clickLabel(modal, LABELS.save))) {
        throw new Error('找不到保存按钮');
      }

      let patch = '';
      for (let waited = 0; waited < 15000; waited += 500) {
        await page.waitForTimeout(500);
        patch = readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8');
        if (patch.includes('gui_demo:')) break;
      }
      if (!patch.includes('gui_demo:')) throw new Error('cordis.patch.yml 未写入 gui_demo');
      await panel.getByText('gui_demo', { exact: true }).first().waitFor({ timeout: 20000 });
      await page.screenshot({ path: path.join(shots, 'c2-server-added.png'), fullPage: true });
      return { server: 'gui_demo', persisted: true };
    });

    await check('C3 对话链路：隔离工作区调用 mcp_manage 与 gui_demo 工具并渲染卡片', async () => {
      if (!(await clickLabel(page, LABELS.newSession))) throw new Error('找不到新建会话入口');
      await page.waitForTimeout(1500);

      const placeholder = await composer(page).getAttribute('placeholder');
      if (placeholder && /选择.*工作区|Choose a workspace/.test(placeholder)) {
        await clickLabel(page, LABELS.workspace, false);
        await page.waitForTimeout(1500);
        await page.getByRole('treeitem').first().click();
        await page.waitForTimeout(2000);
      }

      const box = composer(page);
      await box.waitFor({ state: 'visible' });
      await box.click();
      await box.fill('MCP_CASE:gui_demo:browser');
      await clickLabel(page, LABELS.send, false);
      await page
        .getByText('mock：MCP 返回 pong:browser', { exact: false })
        .first()
        .waitFor({ timeout: 60000 });
      await page.screenshot({ path: path.join(shots, 'c3-chat-reply.png'), fullPage: true });

      const turn = page.getByText(LABELS.turn).last();
      if (await turn.count()) {
        await turn.click();
        await page.waitForTimeout(1000);
      }
      for (const name of LABELS.toolGroup) {
        const btn = page.getByRole('button', { name });
        if (await btn.count()) {
          await btn.first().click();
          await page.waitForTimeout(1000);
          break;
        }
      }
      const bodyText = await page.locator('body').innerText();
      if (!/mcp_manage/.test(bodyText)) throw new Error('对话中缺少 mcp_manage 工具卡片');
      await page.screenshot({ path: path.join(shots, 'c3-toolcards.png'), fullPage: true });
      return { reply: 'pong:browser', toolCard: 'mcp_manage' };
    });

    await check('C4 组合包配置页删除服务器并同步清理 cordis.patch.yml', async () => {
      const sidebarBtn = page.locator('.better-mcp-sidebar-action').first();
      await sidebarBtn.click();
      const detail = page.locator(`[data-plugin-detail="${plugin}"]`);
      const panel = detail.locator('[data-plugin-config] [data-testid="better-mcp-panel"]');
      await panel.getByText('gui_demo', { exact: true }).first().waitFor({ timeout: 20000 });
      if (!(await clickLabel(panel, LABELS.deleteMcp))) {
        throw new Error('找不到删除按钮');
      }
      const dialog = page.locator('[data-testid="better-mcp-delete-modal"]');
      await dialog.waitFor({ state: 'visible', timeout: 10000 });
      if (!(await clickLabel(dialog, LABELS.confirmDelete))) {
        throw new Error('找不到确认删除按钮');
      }

      let patch = '';
      for (let waited = 0; waited < 15000; waited += 500) {
        await page.waitForTimeout(500);
        patch = readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8');
        if (!patch.includes('gui_demo:')) break;
      }
      if (patch.includes('gui_demo:')) throw new Error('cordis.patch.yml 未清理 gui_demo');
      await page.screenshot({ path: path.join(shots, 'c4-server-deleted.png'), fullPage: true });
      return { deleted: 'gui_demo' };
    });

    await check('C5 控制台与页面零报错', async () => {
      if (consoleErrors.length || pageErrors.length) {
        throw new Error(
          `console=${JSON.stringify(consoleErrors)} page=${JSON.stringify(pageErrors)}`,
        );
      }
      return { consoleErrors: 0, pageErrors: 0 };
    });
  } catch (err) {
    console.error(err);
    const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
    results.push({ label: 'FATAL', status: 'FAIL', error: message });
  } finally {
    writeFileSync(
      path.join(root, 'browser-results.json'),
      JSON.stringify({ results, consoleErrors, pageErrors }, null, 2),
      'utf8',
    );
    await context.close();
    await browser.close();
  }

  const fail = results.filter((r) => r.status === 'FAIL').length;
  console.log('RDT_BROWSER_DONE', JSON.stringify({ pass: results.length - fail, fail }));
  process.exit(fail ? 1 : 0);
}

await main();
