// 真机测试共享浏览器操作库：封装 Playwright 启动、弹窗/工作区/预设切换、0.4.1 插件详情页与配置页导航、工具卡片展开及结果落盘。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { type Browser, type BrowserContext, chromium, type Locator, type Page } from 'playwright';

import {
  formatMockError,
  formatMockStep,
  formatMockText,
  formatMockToolCall,
  formatMockTurn,
  type MockStepInput,
  type MockToolCallInput,
} from './mock-directive.ts';
import { type RealDeviceTestState, toSlashPath } from './rdt-lib.ts';
import { createRdtTestRunner, parseRdtCliArgs, type RdtCaseResult } from './session-ops.ts';

export {
  formatMockError,
  formatMockStep,
  formatMockText,
  formatMockToolCall,
  formatMockTurn,
  type MockStepInput,
  type MockToolCallInput,
  parseRdtCliArgs,
};

/** 通用 GUI 中英文标签映射。 */
export const DEFAULT_GUI_LABELS = {
  welcome: ['继续', 'Continue'],
  workspace: ['选择工作区', 'Choose workspace'],
  send: ['发送消息', 'Send message'],
  newSession: ['新建会话', 'New session'],
  plugins: ['插件', 'Plugins'],
  installed: ['已安装', 'Installed'],
  settingsTab: ['设置', 'Settings'],
  configure: ['配置', 'Configure'],
  turn: /已完成|Completed/,
  toolGroup: ['已调用工具', 'Called tools'],
  save: ['保存', 'Save'],
} as const;

/** 浏览器预设名称映射。 */
export type BrowserPresetSelector = 'standard' | 'ptc' | 'lite' | RegExp;

/** 浏览器真机测试运行上下文。 */
export interface BrowserTestSession {
  readonly state: RealDeviceTestState;
  readonly stateFile: string;
  readonly root: string;
  readonly shots: string;
  readonly plugin: string;
  readonly browser: Browser;
  readonly context: BrowserContext;
  readonly page: Page;
  readonly consoleErrors: string[];
  readonly pageErrors: string[];
  readonly results: RdtCaseResult[];
  readonly welcomeDismissed: boolean;
  check(label: string, fn: () => Promise<unknown>): Promise<boolean>;
  assertZeroErrors(): { consoleErrors: number; pageErrors: number };
  screenshot(fileName: string): Promise<string>;
  finish(): Promise<never>;
}

/** 关闭可能出现的欢迎弹窗。 */
export async function dismissWelcome(page: Page): Promise<boolean> {
  for (const name of DEFAULT_GUI_LABELS.welcome) {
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
export function composer(page: Page): Locator {
  return page.locator('textarea, [contenteditable="true"]').first();
}

/** 按中英文标签依次尝试点击容器内的按钮。 */
export async function clickLabel(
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
export async function clickBackCrumb(page: Page): Promise<boolean> {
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

/** 若输入框尚未绑定工作区，则选择第一个可用工作区。 */
export async function chooseWorkspaceIfNeeded(page: Page): Promise<boolean> {
  const placeholder = await composer(page).getAttribute('placeholder');
  if (placeholder && /选择.*工作区|Choose a workspace/.test(placeholder)) {
    await clickLabel(page, DEFAULT_GUI_LABELS.workspace, false);
    await page.waitForTimeout(1200);
    await page.getByRole('treeitem').first().click();
    await page.waitForTimeout(1500);
    return true;
  }
  return false;
}

/** 在新会话草稿中切换预设（当预设菜单可见时）。 */
export async function selectSessionPreset(
  page: Page,
  preset: BrowserPresetSelector,
): Promise<void> {
  const pattern =
    preset instanceof RegExp
      ? preset
      : preset === 'standard'
        ? /传统模式|标准模式|Legacy|Standard/
        : preset === 'ptc'
          ? /智能体模式|PTC 模式|Agent/
          : /简洁模式|Concise/;
  const trigger = page
    .locator('button')
    .filter({
      hasText: /传统模式|标准模式|简洁模式|智能体模式|PTC 模式|Legacy|Standard|Agent|Concise/,
    })
    .first();
  if (!(await trigger.count())) return;
  await trigger.waitFor({ state: 'visible', timeout: 10_000 });
  if (pattern.test(await trigger.innerText())) return;
  await trigger.click();
  await page.waitForTimeout(400);
  const option = page.getByRole('menuitem', { name: pattern }).first();
  if (await option.count()) {
    await option.click();
  } else {
    await page.getByText(pattern).last().click();
  }
  await page.waitForTimeout(400);
}

/** 发送一条对话消息（按需自动选择工作区与预设）。 */
export async function sendChatPrompt(
  page: Page,
  text: string,
  options?: { readonly newSession?: boolean; readonly preset?: BrowserPresetSelector },
): Promise<void> {
  if (options?.newSession) {
    if (!(await clickLabel(page, DEFAULT_GUI_LABELS.newSession))) {
      throw new Error('找不到新建会话入口');
    }
    await page.waitForTimeout(1500);
  }
  await chooseWorkspaceIfNeeded(page);
  if (options?.preset) {
    await selectSessionPreset(page, options.preset);
  }
  const box = composer(page);
  await box.waitFor({ state: 'visible' });
  await box.click();
  await box.fill(text);
  await clickLabel(page, DEFAULT_GUI_LABELS.send, false);
}

/** 展开最近一轮对话的折叠行与已调用工具分组。 */
export async function expandLatestTurnTools(page: Page): Promise<void> {
  const turn = page.getByText(DEFAULT_GUI_LABELS.turn).last();
  if (await turn.count()) {
    await turn.click();
    await page.waitForTimeout(1000);
  }
  for (const name of DEFAULT_GUI_LABELS.toolGroup) {
    const btn = page.getByRole('button', { name });
    if (await btn.count()) {
      await btn.first().click();
      await page.waitForTimeout(1000);
      break;
    }
  }
}

/** 读取插件包或子行在界面上可能出现的中英文显示名。 */
export function readPackageDisplayNames(
  pkgDir: string,
  fallbackName: string,
  localeSubDir = 'locale',
): string[] {
  return [
    ...new Set([
      ...['zh', 'en'].flatMap((lang) => {
        try {
          const parsed = JSON.parse(
            readFileSync(path.join(pkgDir, localeSubDir, `${lang}.json`), 'utf8'),
          ) as { meta?: { title?: unknown } };
          return typeof parsed.meta?.title === 'string' ? [parsed.meta.title] : [];
        } catch {
          return [];
        }
      }),
      fallbackName,
    ]),
  ];
}

/** 适配 0.4.1 插件页：打开插件详情页并切换至「设置」标签页。 */
export async function openPackageDetail(page: Page, plugin: string): Promise<Locator> {
  if (!(await clickLabel(page, DEFAULT_GUI_LABELS.plugins))) throw new Error('找不到插件页入口');
  await page.waitForTimeout(800);
  const card = page.locator(`[data-plugin-package="${plugin}"]`);
  if (!(await card.isVisible().catch(() => false))) {
    await clickBackCrumb(page);
    await clickBackCrumb(page);
  }
  await card.waitFor({ state: 'visible', timeout: 60_000 });
  const detail = page.locator(`[data-plugin-detail="${plugin}"]`);
  if (!(await detail.isVisible().catch(() => false))) {
    await card.locator('button').first().click();
    await detail.waitFor({ state: 'visible', timeout: 30_000 });
  }
  for (const tabName of DEFAULT_GUI_LABELS.settingsTab) {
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
}

/** 打开指定插件行的配置页并返回 `[data-plugin-config]` 容器。 */
export async function openRowConfig(
  page: Page,
  plugin: string,
  displayNames: readonly string[],
): Promise<Locator> {
  const detail = await openPackageDetail(page, plugin);
  const configArea = page.locator('[data-plugin-config]');
  if (!(await configArea.isVisible().catch(() => false))) {
    const targets = DEFAULT_GUI_LABELS.configure.flatMap((prefix) =>
      displayNames.map((name) => `${prefix} ${name}`),
    );
    if (!(await clickLabel(detail, targets)) && !(await clickLabel(page, targets))) {
      throw new Error(`找不到 ${plugin} 行的配置入口`);
    }
    await configArea.waitFor({ state: 'visible', timeout: 30_000 });
  }
  return configArea;
}

/** 在指定容器内按角色或关联标签查找表单控件。 */
export async function findConfigControl(
  scope: Page | Locator,
  names: readonly string[],
  role: 'label' | 'switch' | 'button' = 'label',
): Promise<Locator> {
  for (const name of names) {
    const control =
      role === 'switch'
        ? scope.getByRole('switch', { name, exact: true })
        : role === 'button'
          ? scope.getByRole('button', { name, exact: true })
          : scope.getByLabel(name, { exact: true });
    if (await control.count()) return control.first();
  }
  throw new Error(`找不到控件：${names.join(' / ')}`);
}

/** 轮询 `cordis.patch.yml` 直到满足断言条件。 */
export async function waitForCordisPatch(
  page: Page,
  profileDir: string,
  predicate: (content: string) => boolean,
  timeoutMs = 15_000,
): Promise<string> {
  const patchPath = path.join(profileDir, 'cordis.patch.yml');
  let content = '';
  for (let waited = 0; waited < timeoutMs; waited += 500) {
    await page.waitForTimeout(500);
    content = readFileSync(patchPath, 'utf8');
    if (predicate(content)) return content;
  }
  return content;
}

/** 启动带错误收集与统一结果落盘的隔离浏览器测试会话。 */
export async function launchBrowserSession(
  state: RealDeviceTestState,
  stateFile: string,
  options?: {
    readonly profileOpt?: string;
    readonly viewport?: { width: number; height: number };
    readonly settleMs?: number;
  },
): Promise<BrowserTestSession> {
  const url = state.guiUrl;
  if (!url) {
    const targetFlag = options?.profileOpt
      ? `--profile ${state.profile}`
      : `--state "${toSlashPath(stateFile)}"`;
    throw new Error(
      `状态文件缺少 guiUrl：请先运行 node .agents/skills/real-device-test/scripts/gui-up.ts ${targetFlag} 启动隔离 GUI`,
    );
  }

  const root = state.profileDir;
  const shots = process.env.RDT_SHOTS ?? path.join(root, 'shots');
  mkdirSync(shots, { recursive: true });

  const runner = createRdtTestRunner(root, 'browser-results.json');
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  const browser = await chromium.launch({
    channel: 'chrome',
    headless: process.env.RDT_HEADLESS !== '0',
  });
  const context = await browser.newContext({
    viewport: options?.viewport ?? { width: 1280, height: 1000 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err?.stack ?? String(err));
  });

  const resp = await page.goto(url, { waitUntil: 'domcontentloaded' });
  if (resp?.status() !== 200) {
    await context.close();
    await browser.close();
    throw new Error(`打开 GUI 失败：HTTP ${String(resp?.status())}`);
  }
  await page.waitForTimeout(options?.settleMs ?? 5000);
  const welcomeDismissed = await dismissWelcome(page);
  console.log('GUI 已加载', JSON.stringify({ welcome: welcomeDismissed }));

  return {
    state,
    stateFile,
    root,
    shots,
    plugin: state.plugin,
    browser,
    context,
    page,
    consoleErrors,
    pageErrors,
    results: runner.results,
    welcomeDismissed,
    check: runner.check,
    assertZeroErrors(): { consoleErrors: number; pageErrors: number } {
      if (consoleErrors.length > 0 || pageErrors.length > 0) {
        throw new Error(
          `控制台报错 ${consoleErrors.length} 条，pageerror ${pageErrors.length} 条：${[
            ...consoleErrors,
            ...pageErrors,
          ].join(' | ')}`,
        );
      }
      return { consoleErrors: 0, pageErrors: 0 };
    },
    async screenshot(fileName: string): Promise<string> {
      const target = path.join(shots, fileName);
      await page.screenshot({ path: target, fullPage: true });
      return target;
    },
    async finish(): Promise<never> {
      writeFileSync(
        path.join(root, 'browser-results.json'),
        JSON.stringify(runner.results, null, 2),
        'utf8',
      );
      await context.close();
      await browser.close();
      const fail = runner.results.filter((r) => r.status === 'FAIL').length;
      console.log('RDT_BROWSER_DONE', JSON.stringify({ pass: runner.results.length - fail, fail }));
      process.exit(fail ? 1 : 0);
    },
  };
}
