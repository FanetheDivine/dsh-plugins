#!/usr/bin/env node
// 真机测试浏览器驱动：读取隔离状态 JSON，用 Playwright 驱动无头 Chrome 执行 meta-tools 前端用例（C1–C5）与控制台零报错检查。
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
  '使用 Playwright 驱动 Chrome 对隔离 GUI 执行 meta-tools 前端真机用例（C1–C5），结果写入 browser-results.json。',
  '用法: node .agents/skills/real-device-test/scripts/browser-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_HEADLESS=0 时显示浏览器窗口。',
].join('\n');

/** GUI 中英文标签映射。 */
const LABELS = {
  welcome: ['继续', 'Continue'],
  workspace: ['选择工作区', 'Choose workspace'],
  send: ['发送消息', 'Send message'],
  plugins: ['插件', 'Plugins'],
  installed: ['已安装', 'Installed'],
  settingsTab: ['设置', 'Settings'],
  configure: ['配置', 'Configure'],
  turn: /已完成|Completed/,
  toolGroup: ['已调用工具', 'Called tools'],
  save: ['保存', 'Save'],
  workspaceListLabel: ['查看工作区', 'View workspaces'],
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

/** 按中英文标签依次尝试点击按钮。 */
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

/** 尝试点击面包屑返回插件列表。 */
async function clickBackCrumb(page: Page): Promise<boolean> {
  for (const label of ['返回插件', 'Back to plugins']) {
    const btn = page.getByRole('button', { name: label, exact: true });
    if (await btn.count()) {
      await btn.first().click();
      await page.waitForTimeout(500);
      return true;
    }
  }
  const anyBack = page.locator('button[aria-label^="返回 "], button[aria-label^="Back to "]');
  if (await anyBack.count()) {
    await anyBack.first().click();
    await page.waitForTimeout(500);
    return true;
  }
  return false;
}

/** 在配置页按角色查找控件。 */
async function configControl(
  scope: Page | Locator,
  names: readonly string[],
  role: 'switch' | 'button',
): Promise<Locator> {
  for (const name of names) {
    const control = scope.getByRole(role, { name, exact: true });
    if (await control.count()) return control.first();
  }
  throw new Error(`找不到控件：${names.join(' / ')}`);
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
  const displayNames = [
    ...new Set([
      ...['zh', 'en'].flatMap((lang) => {
        try {
          const parsed = JSON.parse(
            readFileSync(path.join(state.pkgDir, 'locale', `${lang}.json`), 'utf8'),
          ) as { meta?: { title?: unknown } };
          return typeof parsed.meta?.title === 'string' ? [parsed.meta.title] : [];
        } catch {
          return [];
        }
      }),
      plugin,
    ]),
  ];
  const withNames = (prefixes: readonly string[]): string[] =>
    prefixes.flatMap((prefix) => displayNames.map((name) => `${prefix} ${name}`));

  const shots = process.env.RDT_SHOTS ?? path.join(root, 'shots');
  mkdirSync(shots, { recursive: true });

  const openPackageDetail = async (page: Page): Promise<Locator> => {
    if (!(await clickLabel(page, LABELS.plugins))) throw new Error('找不到插件页入口');
    await page.waitForTimeout(800);
    const card = page.locator(`[data-plugin-package="${plugin}"]`);
    if (!(await card.isVisible().catch(() => false))) {
      await clickBackCrumb(page);
      await clickBackCrumb(page);
    }
    await card.waitFor({ state: 'visible', timeout: 60000 });
    const detail = page.locator(`[data-plugin-detail="${plugin}"]`);
    if (!(await detail.isVisible().catch(() => false))) {
      await card.locator('button').first().click();
      await detail.waitFor({ state: 'visible', timeout: 30000 });
    }
    for (const tabName of LABELS.settingsTab) {
      const tab = detail.getByRole('tab', { name: tabName, exact: true });
      if (await tab.count()) {
        if ((await tab.first().getAttribute('aria-selected')) !== 'true') {
          await tab.first().click();
          await page.waitForTimeout(400);
        }
        break;
      }
    }
    return detail;
  };

  const openRowConfig = async (page: Page): Promise<Locator> => {
    const detail = await openPackageDetail(page);
    const configArea = page.locator('[data-plugin-config]');
    if (!(await configArea.isVisible().catch(() => false))) {
      if (!(await clickLabel(detail, withNames(LABELS.configure)))) {
        if (!(await clickLabel(page, withNames(LABELS.configure)))) {
          throw new Error(`找不到 ${plugin} 行的配置入口`);
        }
      }
      await configArea.waitFor({ state: 'visible', timeout: 30000 });
    }
    return configArea;
  };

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

    await check('C1 对话冒烟：调用 workspace_list 并渲染工具卡片与回复', async () => {
      const placeholder = await composer(page).getAttribute('placeholder');
      if (placeholder && /选择.*工作区|Choose a workspace/.test(placeholder)) {
        await clickLabel(page, LABELS.workspace, false);
        await page.waitForTimeout(1500);
        await page.getByRole('treeitem').first().click();
        await page.waitForTimeout(2000);
      }
      const box = composer(page);
      await box.click();
      await box.fill('MOCK_TOOL:workspace_list {}');
      await clickLabel(page, LABELS.send, false);
      await page
        .getByText(/mock：工具返回 [\s\S]*test-workspace/)
        .first()
        .waitFor({ timeout: 60000 });
      await page.screenshot({ path: path.join(shots, 'c1-reply.png'), fullPage: true });

      const turn = page.getByText(LABELS.turn).last();
      if (await turn.count()) {
        await turn.click();
        await page.waitForTimeout(1200);
      }
      for (const name of LABELS.toolGroup) {
        const btn = page.getByRole('button', { name });
        if (await btn.count()) {
          await btn.first().click();
          await page.waitForTimeout(1200);
          break;
        }
      }
      const text = await page.locator('body').innerText();
      if (!/workspace_list/.test(text)) throw new Error('对话中没有 workspace_list 工具卡片');
      await page.screenshot({ path: path.join(shots, 'c1-toolcard.png'), fullPage: true });
      return { reply: true, toolCard: 'workspace_list' };
    });

    await check('C2 插件页：被测插件已安装且启用', async () => {
      const detail = await openPackageDetail(page);
      await page
        .getByText(new RegExp(LABELS.installed.join('|')))
        .first()
        .waitFor({ timeout: 60000 });
      const toggle = detail.getByRole('switch');
      if (!(await toggle.count())) throw new Error(`${plugin} 没有启用开关`);
      const enabled = (await toggle.first().getAttribute('aria-checked')) === 'true';
      await page.screenshot({ path: path.join(shots, 'c2-plugins.png'), fullPage: true });
      if (!enabled) throw new Error(`${plugin} 的启用开关为关闭状态`);
      return { plugin, listed: true, enabled };
    });

    await check('C3 行配置页：默认模型、预设选择器与三组 14 个工具开关正常渲染', async () => {
      const configArea = await openRowConfig(page);
      await configArea
        .locator('[data-dsh-meta-tools-model="default"]')
        .waitFor({ state: 'visible', timeout: 20000 });
      await configArea
        .locator('[data-dsh-meta-tools-preset="default"]')
        .waitFor({ state: 'visible', timeout: 20000 });
      for (const group of ['sessionModel', 'workspace', 'sessionRead', 'sessionManage']) {
        await configArea
          .locator(`[data-dsh-meta-tools-group="${group}"]`)
          .waitFor({ state: 'visible', timeout: 10000 });
      }
      const toolRows = await configArea.locator('[data-dsh-meta-tools-config]').count();
      if (toolRows !== 14) throw new Error(`应渲染 14 个工具开关行，实际 ${toolRows}`);
      await page.screenshot({ path: path.join(shots, 'c3-config.png'), fullPage: true });
      return { groups: 4, toolRows };
    });

    await check('C4 配置页：切换 workspace_list 开关保存写入 cordis.patch.yml 并还原', async () => {
      const configArea = await openRowConfig(page);
      const toggle = await configControl(configArea, LABELS.workspaceListLabel, 'switch');
      if ((await toggle.getAttribute('aria-checked')) !== 'true') {
        throw new Error('workspace_list 开关初始应为开');
      }
      await toggle.click();
      const save = await configControl(configArea, LABELS.save, 'button');
      if (await save.isDisabled()) throw new Error('修改开关后保存按钮应可用');
      await save.click();

      let patch = '';
      for (let waited = 0; waited < 15000; waited += 500) {
        await page.waitForTimeout(500);
        patch = readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8');
        if (/workspace_list:\s*false/.test(patch)) break;
      }
      if (!/workspace_list:\s*false/.test(patch)) {
        throw new Error('cordis.patch.yml 未写入 workspace_list: false');
      }
      await page.screenshot({ path: path.join(shots, 'c4-saved-off.png'), fullPage: true });

      await toggle.click();
      await save.click();
      let restored = false;
      for (let waited = 0; waited < 15000; waited += 500) {
        await page.waitForTimeout(500);
        patch = readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8');
        if (!/workspace_list:\s*false/.test(patch)) {
          restored = true;
          break;
        }
      }
      if (!restored) throw new Error('workspace_list 开关还原后未写入 cordis.patch.yml');
      return { savedOff: true, restored: true };
    });

    await check('C5 浏览器控制台与页面零报错', async () => {
      if (consoleErrors.length > 0 || pageErrors.length > 0) {
        throw new Error(
          `控制台报错 ${consoleErrors.length} 条，pageerror ${pageErrors.length} 条：${[
            ...consoleErrors,
            ...pageErrors,
          ].join(' | ')}`,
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
      JSON.stringify(results, null, 2),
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
