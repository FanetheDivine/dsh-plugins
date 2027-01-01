#!/usr/bin/env node
// 真机测试浏览器驱动：读取隔离状态 JSON，用 Playwright 驱动 Chrome 验证对话、插件页、行配置页、会话接管菜单与样式以及控制台零报错。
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
  '使用 Playwright 驱动 Chrome 对隔离 GUI 执行前端真机用例（C1–C8），结果写入 browser-results.json。',
  '用法: node .agents/skills/real-device-test/scripts/browser-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_HEADLESS=0 时显示浏览器窗口。',
].join('\n');

/** GUI 的中英文标签，按顺序尝试取第一个存在的。 */
const LABELS = {
  welcome: ['继续', 'Continue'],
  closeOverlay: ['关闭', 'Close'],
  workspace: ['选择工作区', 'Choose workspace'],
  send: ['发送消息', 'Send message'],
  plugins: ['插件', 'Plugins'],
  installed: ['已安装', 'Installed'],
  settingsTab: ['设置', 'Settings'],
  configure: ['配置', 'Configure'],
  save: ['保存', 'Save'],
  setDefault: ['设为默认', 'Set as default'],
} as const;

/** 读取包及子行在界面上可能的显示名。 */
function readTitles(repo: string, relDir: string): string[] {
  return ['zh', 'en'].flatMap((lang) => {
    try {
      const parsed = JSON.parse(readFileSync(path.join(repo, relDir, `${lang}.json`), 'utf8')) as {
        meta?: { title?: unknown };
      };
      return typeof parsed.meta?.title === 'string' ? [parsed.meta.title] : [];
    } catch {
      return [];
    }
  });
}

/** 关闭可能出现的欢迎弹窗或首次鉴权弹窗。 */
async function dismissInitialModals(page: Page): Promise<void> {
  for (const name of LABELS.welcome) {
    const btn = page.getByRole('button', { name, exact: true });
    if (await btn.count()) {
      await btn.first().click();
      await page.waitForTimeout(1000);
    }
  }
  const overlayPanel = page.locator('[data-dsh-lark-auth-panel]');
  if (await overlayPanel.count()) {
    for (const name of LABELS.closeOverlay) {
      const btn = page.getByRole('button', { name, exact: true });
      if (await btn.count()) {
        await btn.first().click();
        await page.waitForTimeout(600);
        break;
      }
    }
  }
}

/** 获取消息输入框定位器。 */
function composer(page: Page): Locator {
  return page.locator('textarea, [contenteditable="true"]').first();
}

/** 按中英文标签依次尝试点击按钮。 */
async function clickLabel(page: Page, names: readonly string[], exact = true): Promise<boolean> {
  for (const name of names) {
    const btn = page.getByRole('button', { name, exact });
    if (await btn.count()) {
      await btn.first().click();
      return true;
    }
  }
  return false;
}

/** 尝试点击面包屑返回按钮回到上级或插件列表。 */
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
  const displayNames = [...new Set([...readTitles(state.pkgDir, 'locale'), plugin])];
  const taskDisplayNames = [
    ...new Set([...readTitles(state.pkgDir, 'rows/lark-super-agent/locale'), 'lark-super-agent']),
  ];
  const withNames = (
    prefixes: readonly string[],
    names: readonly string[] = displayNames,
  ): string[] => prefixes.flatMap((prefix) => names.map((name) => `${prefix} ${name}`));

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

  const openRowConfig = async (page: Page, names: readonly string[]): Promise<void> => {
    await openPackageDetail(page);
    if (!(await clickLabel(page, withNames(LABELS.configure, names)))) {
      throw new Error(`找不到行 ${names.join(' / ')} 的配置入口`);
    }
    await page.locator('[data-plugin-config]').waitFor({ state: 'visible', timeout: 30000 });
  };

  const results: { label: string; status: 'PASS' | 'FAIL'; detail?: unknown; error?: string }[] =
    [];
  const consoleErrors: string[] = [];
  const expectedStatus404: string[] = [];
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
    if (msg.type() !== 'error') return;
    const text = msg.text();
    const location = msg.location().url;
    if (
      text.includes('Failed to load resource') &&
      text.includes('404') &&
      location.includes('/lark-super-agent/session/status')
    ) {
      expectedStatus404.push(`${text} (${location})`);
      return;
    }
    consoleErrors.push(location ? `${text} (${location})` : text);
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err?.stack ?? String(err));
  });

  try {
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded' });
    if (resp?.status() !== 200) throw new Error(`打开 GUI 失败：HTTP ${String(resp?.status())}`);
    await page.waitForTimeout(5000);
    await dismissInitialModals(page);

    await check('C1 对话冒烟：在隔离工作区发送消息并收到 mock 回复', async () => {
      const placeholder = await composer(page).getAttribute('placeholder');
      if (placeholder && /选择.*工作区|Choose a workspace/.test(placeholder)) {
        await clickLabel(page, LABELS.workspace, false);
        await page.waitForTimeout(1500);
        await page.getByRole('treeitem').first().click();
        await page.waitForTimeout(2000);
      }
      const box = composer(page);
      await box.click();
      await box.fill('RDT_GUI_PING');
      await clickLabel(page, LABELS.send, false);
      await page.getByText('mock：已收到', { exact: false }).first().waitFor({ timeout: 60000 });
      await page.screenshot({ path: path.join(shots, 'c1-reply.png'), fullPage: true });
      return { reply: true };
    });

    await check('C2 插件页：被测插件已安装且启用', async () => {
      const detail = await openPackageDetail(page);
      await page
        .getByText(LABELS.installed[0], { exact: true })
        .first()
        .waitFor({ timeout: 60000 });
      const toggle = detail.getByRole('switch');
      if (!(await toggle.count())) throw new Error(`${plugin} 没有启用开关`);
      const enabled = (await toggle.first().getAttribute('aria-checked')) === 'true';
      await page.screenshot({ path: path.join(shots, 'c2-plugins.png'), fullPage: true });
      if (!enabled) throw new Error(`${plugin} 的启用开关为关闭状态`);
      return { plugin, listed: true, enabled };
    });

    await check('C3 主行配置页：连接面板、工作区、模型与预设选择器可用', async () => {
      await openRowConfig(page, displayNames);
      await page
        .locator('[data-dsh-lark-auth-panel]')
        .waitFor({ state: 'visible', timeout: 30000 });
      await page.locator('[data-dsh-lark-config-workspace]').waitFor({ state: 'visible' });
      const modelField = page.locator('[data-dsh-lark-config-model]');
      await modelField.waitFor({ state: 'visible' });
      await modelField.locator('button').first().click();
      await page.locator('[data-model-menu]').waitFor({ state: 'visible', timeout: 15000 });
      await page.keyboard.press('Escape');
      await page.locator('[data-dsh-lark-config-preset]').waitFor({ state: 'visible' });
      await page.screenshot({ path: path.join(shots, 'c3-main-config.png'), fullPage: true });
      return { mainConfigVisible: true, modelMenuOpened: true };
    });

    await check('C4 调度行配置页：切换默认任务类型并保存写入配置', async () => {
      await openRowConfig(page, taskDisplayNames);
      const before = readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8');
      const current = /defaultTaskType:\s*(common|complex)/.exec(before)?.[1] ?? 'common';
      const expected = current === 'complex' ? 'common' : 'complex';
      const setDefaultBtns = page.getByRole('button', { name: LABELS.setDefault[0] });
      const fallbackBtns = page.getByRole('button', { name: LABELS.setDefault[1] });
      const targetBtn = (await setDefaultBtns.count())
        ? setDefaultBtns.first()
        : fallbackBtns.first();
      await targetBtn.waitFor({ state: 'visible', timeout: 15000 });
      await targetBtn.click();

      let saveBtn = page.getByRole('button', { name: LABELS.save[0], exact: true });
      if (!(await saveBtn.count())) {
        saveBtn = page.getByRole('button', { name: LABELS.save[1], exact: true });
      }
      if (await saveBtn.isDisabled()) throw new Error('修改默认任务类型后保存按钮应可用');
      await saveBtn.click();

      let patch = '';
      for (let waited = 0; waited < 15000; waited += 500) {
        await page.waitForTimeout(500);
        patch = readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8');
        if (patch.includes(`defaultTaskType: ${expected}`)) break;
      }
      if (!patch.includes(`defaultTaskType: ${expected}`)) {
        throw new Error(`cordis.patch.yml 未写入 defaultTaskType: ${expected}`);
      }
      await page.screenshot({ path: path.join(shots, 'c4-task-config.png'), fullPage: true });
      return { saved: true, defaultTaskType: expected };
    });

    let sessionRowKey = '';
    const targetSessionRow = () => page.locator('[data-row-key^="session:"]').first();
    const titleStyleOf = async (row: Locator) => {
      const title = row.locator(':scope > span').nth(1);
      return await title.evaluate((element) => {
        const view = globalThis as unknown as {
          getComputedStyle(target: unknown): { color: string; fontWeight: string };
        };
        const style = view.getComputedStyle(element);
        return { color: style.color, fontWeight: style.fontWeight };
      });
    };
    const linkColorOf = async (row: Locator) => {
      const title = row.locator(':scope > span').nth(1);
      return await title.evaluate((element) => {
        const view = globalThis as unknown as {
          document: {
            createElement(tag: string): {
              style: { color: string };
              remove(): void;
            };
          };
          getComputedStyle(target: unknown): { color: string };
        };
        const probe = view.document.createElement('span');
        probe.style.color = 'var(--dsw-alias-link)';
        element.parentElement?.appendChild(probe as never);
        const color = view.getComputedStyle(probe).color;
        probe.remove();
        return color;
      });
    };
    const superAgentRowPattern = new RegExp(
      taskDisplayNames.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
    );
    const superAgentRow = () =>
      page.locator('[data-plugin-row]').filter({ hasText: superAgentRowPattern }).first();
    const waitSuperAgentRowState = async (expectOff: boolean): Promise<void> => {
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const row = superAgentRow();
        if ((await row.count()) > 0) {
          const state = await row.getAttribute('data-state');
          if (expectOff ? state === 'off' : state !== 'off') return;
        }
        await page.waitForTimeout(500);
      }
      throw new Error(`lark-super-agent 行未进入${expectOff ? '停用' : '启用'}状态`);
    };
    const openSessionConversation = async (): Promise<void> => {
      const row = targetSessionRow();
      await row.waitFor({ state: 'visible', timeout: 15000 });
      await row.click();
      await composer(page).waitFor({ state: 'visible', timeout: 15000 });
      await page.waitForTimeout(500);
    };
    const headerMoreButton = () =>
      page
        .locator(
          'button[aria-haspopup="menu"][aria-label="更多操作"], button[aria-haspopup="menu"][aria-label="More actions"]',
        )
        .first();

    await check('C6 会话菜单接管：侧栏行菜单与头部更多菜单均可接管与取消接管', async () => {
      await openSessionConversation();
      const row = targetSessionRow();
      sessionRowKey = (await row.getAttribute('data-row-key')) ?? '';
      if (!sessionRowKey.startsWith('session:')) {
        throw new Error(`无法读取当前会话行标识：${sessionRowKey}`);
      }

      await row.click({ button: 'right' });
      const rowTake = page.getByRole('menuitem', { name: '接管会话', exact: true });
      await rowTake.waitFor({ state: 'visible', timeout: 15000 });
      await rowTake.click();
      await page.getByText('已接管此会话', { exact: true }).last().waitFor({ timeout: 15000 });

      await row.click({ button: 'right' });
      const rowRelease = page.getByRole('menuitem', { name: '取消接管', exact: true });
      await rowRelease.waitFor({ state: 'visible', timeout: 15000 });
      await rowRelease.click();
      await page.getByText('已取消接管', { exact: true }).last().waitFor({ timeout: 15000 });

      const more = headerMoreButton();
      await more.waitFor({ state: 'visible', timeout: 15000 });
      await more.click();
      const headerTake = page.getByRole('menuitem', { name: '接管会话', exact: true });
      await headerTake.waitFor({ state: 'visible', timeout: 15000 });
      await headerTake.click();
      await page.getByText('已接管此会话', { exact: true }).last().waitFor({ timeout: 15000 });

      await more.click();
      const headerRelease = page.getByRole('menuitem', { name: '取消接管', exact: true });
      await headerRelease.waitFor({ state: 'visible', timeout: 15000 });
      await headerRelease.click();
      await page.getByText('已取消接管', { exact: true }).last().waitFor({ timeout: 15000 });
      return { rowKey: sessionRowKey, rowMenu: true, headerMenu: true };
    });

    await check('C7 /manage 命令：单个命令按状态切换并同步菜单文案', async () => {
      await openSessionConversation();
      const box = composer(page);
      await box.click();
      await box.fill('/');
      const commandLabel = page.getByText('接管', { exact: true });
      const commandDescription = page.getByText('由调度会话接管此会话，或取消接管', {
        exact: true,
      });
      await commandLabel.first().waitFor({ state: 'visible', timeout: 15000 });
      await commandDescription.first().waitFor({ state: 'visible', timeout: 15000 });
      if ((await commandLabel.count()) !== 1 || (await commandDescription.count()) !== 1) {
        throw new Error(
          '命令菜单应只显示一个名称为「接管」、描述为「由调度会话接管此会话，或取消接管」的命令',
        );
      }
      await box.fill('/manage');
      await box.press('Enter');
      await page.getByText('已接管此会话', { exact: true }).last().waitFor({ timeout: 15000 });
      const row = targetSessionRow();
      await row.click({ button: 'right' });
      await page
        .getByRole('menuitem', { name: '取消接管', exact: true })
        .waitFor({ state: 'visible', timeout: 15000 });
      await page.keyboard.press('Escape');

      await box.click();
      await box.fill('/manage');
      await box.press('Enter');
      await page.getByText('已取消接管', { exact: true }).last().waitFor({ timeout: 15000 });
      await row.click({ button: 'right' });
      await page
        .getByRole('menuitem', { name: '接管会话', exact: true })
        .waitFor({ state: 'visible', timeout: 15000 });
      await page.keyboard.press('Escape');
      return { singleCommand: true, toggled: true };
    });

    await check('C8 接管标题样式与行停用：蓝色加粗、恢复与入口隐藏', async () => {
      await openSessionConversation();
      const row = targetSessionRow();
      sessionRowKey = (await row.getAttribute('data-row-key')) ?? sessionRowKey;
      const sessionId = sessionRowKey.replace(/^session:/, '');
      const linkColor = await linkColorOf(row);

      await row.click({ button: 'right' });
      const take = page.getByRole('menuitem', { name: '接管会话', exact: true });
      await take.waitFor({ state: 'visible', timeout: 15000 });
      await take.click();
      await page.getByText('已接管此会话', { exact: true }).last().waitFor({ timeout: 15000 });
      let style = await titleStyleOf(row);
      if (style.color !== linkColor || style.fontWeight !== '600') {
        throw new Error(`被接管标题样式不符：${JSON.stringify({ style, linkColor })}`);
      }
      const renamedTitle = 'RDT 接管会话';
      await row.click({ button: 'right' });
      const renameItem = page.getByRole('menuitem', { name: /^(重命名|Rename)$/ }).first();
      await renameItem.waitFor({ state: 'visible', timeout: 15000 });
      await renameItem.click();
      const dialog = page.getByRole('dialog').first();
      await dialog.waitFor({ state: 'visible', timeout: 15000 });
      await dialog.locator('input').first().fill(renamedTitle);
      await dialog
        .getByRole('button', { name: /^(重命名|Rename)$/ })
        .first()
        .click();
      await row
        .getByText(renamedTitle, { exact: true })
        .first()
        .waitFor({ state: 'visible', timeout: 15000 });
      await page.waitForTimeout(500);
      style = await titleStyleOf(row);
      if (style.color !== linkColor || style.fontWeight !== '600') {
        throw new Error(`重命名后被接管标题样式未保持：${JSON.stringify({ style, linkColor })}`);
      }
      await page.screenshot({ path: path.join(shots, 'c8-managed-style.png'), fullPage: true });

      const box = composer(page);
      await box.click();
      await box.fill('/manage');
      await box.press('Enter');
      await page.getByText('已取消接管', { exact: true }).last().waitFor({ timeout: 15000 });
      await page.waitForTimeout(500);
      style = await titleStyleOf(row);
      if (style.color === linkColor || style.fontWeight === '600') {
        throw new Error(`取消接管后标题样式未恢复：${JSON.stringify(style)}`);
      }
      if (!(await row.getByText(renamedTitle, { exact: true }).first().isVisible())) {
        throw new Error('取消接管后会话标题未保留');
      }

      await openPackageDetail(page);
      const switchOn = superAgentRow().getByRole('switch');
      await switchOn.waitFor({ state: 'visible', timeout: 15000 });
      await switchOn.click();
      await waitSuperAgentRowState(true);
      await page.waitForTimeout(4500);

      const styleAfterDisable = (await page
        .locator('#dsh-plugin-lark-bridge-session-titles')
        .count())
        ? ((await page.locator('#dsh-plugin-lark-bridge-session-titles').textContent()) ?? '')
        : '';
      if (styleAfterDisable.includes(sessionId)) {
        throw new Error('停用 lark-super-agent 行后标题样式仍然生效');
      }

      await openSessionConversation();
      await targetSessionRow().click({ button: 'right' });
      await page.waitForTimeout(500);
      if (
        (await page.getByRole('menuitem', { name: '接管会话', exact: true }).count()) > 0 ||
        (await page.getByRole('menuitem', { name: '取消接管', exact: true }).count()) > 0
      ) {
        throw new Error('停用 lark-super-agent 行后会话菜单仍显示接管动作');
      }
      await page.keyboard.press('Escape');
      const composerBox = composer(page);
      await composerBox.click();
      await composerBox.fill('/');
      await page.waitForTimeout(800);
      if (
        (await page.getByText('接管', { exact: true }).count()) > 0 ||
        (await page.getByText('由调度会话接管此会话，或取消接管', { exact: true }).count()) > 0
      ) {
        throw new Error('停用 lark-super-agent 行后 /manage 命令仍然出现');
      }
      await page.keyboard.press('Escape');
      await composerBox.fill('');

      await openPackageDetail(page);
      const switchOff = superAgentRow().getByRole('switch');
      await switchOff.waitFor({ state: 'visible', timeout: 15000 });
      await switchOff.click();
      await waitSuperAgentRowState(false);
      await page.waitForTimeout(4500);
      await openSessionConversation();
      await targetSessionRow().click({ button: 'right' });
      await page
        .getByRole('menuitem', { name: '接管会话', exact: true })
        .waitFor({ state: 'visible', timeout: 15000 });
      await page.keyboard.press('Escape');
      return {
        blueBold: true,
        renamePersisted: true,
        restored: true,
        hiddenWhenDisabled: true,
        reenabled: true,
      };
    });

    await check(
      'C5 控制台运行时零报错：除行停用期间状态路由 404 外无 console.error 与 pageerror',
      async () => {
        if (consoleErrors.length > 0 || pageErrors.length > 0) {
          throw new Error(
            `控制台存在报错：console=${JSON.stringify(consoleErrors)} page=${JSON.stringify(pageErrors)}`,
          );
        }
        return { consoleErrors: 0, pageErrors: 0, expectedStatus404: expectedStatus404.length };
      },
    );
  } finally {
    writeFileSync(
      path.join(root, 'browser-results.json'),
      JSON.stringify({ results, consoleErrors, expectedStatus404, pageErrors }, null, 2),
    );
    await browser.close();
  }

  const fail = results.filter((r) => r.status === 'FAIL').length;
  console.log('RDT_BROWSER_DONE', JSON.stringify({ pass: results.length - fail, fail }));
  process.exit(fail ? 1 : 0);
}

await main();
