#!/usr/bin/env node
// 真机测试浏览器驱动：读取隔离状态 JSON，用 Playwright 驱动无头 Chrome 执行 C1-C11 前端用例与控制台零报错检查。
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
  '使用 Playwright 驱动 Chrome 对隔离 GUI 执行前端真机用例（C0–C11），结果写入 browser-results.json。',
  '用法: node .agents/skills/real-device-test/scripts/browser-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_HEADLESS=0 时显示浏览器窗口。',
].join('\n');

/** GUI 中英文标签映射。 */
const LABELS = {
  welcome: ['继续', 'Continue'],
  newSession: ['新对话', '新建对话', 'New session', 'New Session', 'New chat'],
  plugins: ['插件', 'Plugins'],
  settings: ['设置', 'Settings'],
  skillFolders: ['技能文件夹', 'Skill folders'],
  components: ['包含的组件', 'Components'],
  configure: ['配置', 'Configure'],
  createFolder: ['新建文件夹', 'New folder'],
  folderName: ['文件夹名称', 'Folder name'],
  ungrouped: ['未分组的技能', 'Ungrouped skills'],
  defaultLimit: ['默认返回数量', 'Default result count'],
  descriptionMaxLength: ['摘要长度上限', 'Summary length limit'],
  moveToUngrouped: ['未分组', 'Ungrouped'],
  save: ['保存', 'Save'],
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

/** 打开插件页。 */
async function openPluginsPage(page: Page): Promise<void> {
  if (!(await clickLabel(page, LABELS.plugins))) throw new Error('找不到插件页入口');
  await page.waitForTimeout(1500);
}

/** 在指定根容器内按关联标签查找输入框。 */
async function fieldByLabel(root: Page | Locator, names: readonly string[]): Promise<Locator> {
  for (const name of names) {
    const field = root.getByLabel(name, { exact: true });
    if (await field.count()) return field.first();
  }
  throw new Error(`找不到输入框：${names.join(' / ')}`);
}

/** 在指定根容器内按标签查找按钮。 */
async function buttonByLabel(root: Page | Locator, names: readonly string[]): Promise<Locator> {
  for (const name of names) {
    const button = root.getByRole('button', { name, exact: true });
    if (await button.count()) return button.first();
  }
  throw new Error(`找不到按钮：${names.join(' / ')}`);
}

/** 打开宿主「设置」弹窗并返回 dialog 定位器（兼容直接触发按钮、账户/更多菜单与快捷键）。 */
async function openSettingsDialog(page: Page): Promise<Locator> {
  const dialog = page.locator('[data-shortcut-modal="settings"]');
  if (await dialog.isVisible()) return dialog;
  // 1) 回退触发按钮（未挂载 settings.launcher 时）
  const fallback = page.locator('[data-slot="sidebar.settings"] button[aria-haspopup="dialog"]');
  if ((await fallback.count()) > 0 && (await fallback.first().isVisible())) {
    await fallback.first().click();
    await dialog.waitFor({ state: 'visible', timeout: 15000 });
    return dialog;
  }
  // 2) 账户/更多菜单（settings.launcher 槽位）
  const launcher = page.locator('[data-slot="settings.launcher"] button[aria-haspopup="menu"]');
  if ((await launcher.count()) > 0 && (await launcher.first().isVisible())) {
    await launcher.first().click();
    const menu = page.getByRole('menu');
    await menu.waitFor({ state: 'visible', timeout: 5000 });
    for (const name of LABELS.settings) {
      const item = menu.getByRole('menuitem', { name });
      if (await item.count()) {
        await item.first().click();
        await dialog.waitFor({ state: 'visible', timeout: 15000 });
        return dialog;
      }
    }
    await page.keyboard.press('Escape');
  }
  // 3) Web 设置快捷键（窄视口侧边栏收起时的通用入口）
  await page.evaluate(() => {
    (
      globalThis as unknown as {
        document?: { activeElement?: { blur?: () => void } | null };
      }
    ).document?.activeElement?.blur?.();
  });
  await page.keyboard.press('Control+Alt+Comma');
  await dialog.waitFor({ state: 'visible', timeout: 15000 });
  return dialog;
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
  const withNames = (prefixes: readonly string[]) =>
    prefixes.flatMap((prefix) => displayNames.map((name) => `${prefix} ${name}`));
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

  const openPackageDetail = async (page: Page) => {
    if ((await page.locator('[data-plugin-panel]').count()) === 0) {
      await openPluginsPage(page);
    }
    const card = page.locator(`[data-plugin-package="${plugin}"]`);
    const detail = page.locator(`[data-plugin-detail="${plugin}"]`);
    if (await detail.isVisible()) return { card, detail };
    await card.waitFor({ state: 'visible', timeout: 60000 });
    await card.locator('button').first().click();
    await detail.waitFor({ state: 'visible', timeout: 30000 });
    return { card, detail };
  };

  const openBundleSettings = async (page: Page) => {
    const { detail } = await openPackageDetail(page);
    await detail.locator('[data-plugin-config]').waitFor({ state: 'visible', timeout: 30000 });
    await detail.locator('[data-skill-folder-page]').waitFor({ state: 'visible', timeout: 30000 });
    return detail;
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
    if (resp?.status() !== 200) throw new Error(`打开 GUI 失败：HTTP ${resp?.status()}`);
    await page.waitForTimeout(5000);
    const dismissed = await dismissWelcome(page);
    console.log('GUI 已加载', JSON.stringify({ welcome: dismissed }));

    await check('C0 侧边栏快捷按钮：展开/收起适配、点击直达、键盘触发与双语切换', async () => {
      const btn = page.locator('[data-skill-folder-sidebar-action]').first();
      await btn.waitFor({ state: 'visible', timeout: 30000 });

      // 1) 展开态：尺寸 36×36、内含 SVG、无障碍名称与宿主 Tooltip
      const expandedMetrics = await btn.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        const svg = node.querySelector('svg');
        const svgRect = svg?.getBoundingClientRect();
        return {
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          ariaLabel: node.getAttribute('aria-label') ?? '',
          hasTitleAttr: node.hasAttribute('title'),
          svgWidth: svgRect ? Math.round(svgRect.width) : 0,
          svgHeight: svgRect ? Math.round(svgRect.height) : 0,
        };
      });
      if (
        expandedMetrics.width !== 36 ||
        expandedMetrics.height !== 36 ||
        expandedMetrics.svgWidth < 16 ||
        expandedMetrics.svgHeight < 16
      ) {
        throw new Error(`侧栏按钮尺寸或图标异常：${JSON.stringify(expandedMetrics)}`);
      }
      if (!(LABELS.skillFolders as readonly string[]).includes(expandedMetrics.ariaLabel)) {
        throw new Error(`侧栏按钮无障碍名称不符合预期：${JSON.stringify(expandedMetrics)}`);
      }
      if (expandedMetrics.hasTitleAttr) {
        throw new Error('侧栏按钮不应同时携带原生 title（避免与宿主 Tooltip 重叠）');
      }

      let tooltipText = '';
      const expectTooltip = async (
        expectedSide: string,
        trigger: () => Promise<void>,
      ): Promise<void> => {
        const started = Date.now();
        await trigger();
        const bubble = page.locator('[role="tooltip"]').first();
        await bubble.waitFor({ state: 'visible', timeout: 150 });
        const elapsed = Date.now() - started;
        tooltipText = (await bubble.textContent())?.trim() ?? '';
        const actualSide = await bubble.getAttribute('data-side');
        if (elapsed > 150) throw new Error(`侧栏按钮提示出现过慢：${elapsed}ms`);
        if (tooltipText !== expandedMetrics.ariaLabel) {
          throw new Error(
            `侧栏按钮悬停 Tooltip 异常：expected=${expandedMetrics.ariaLabel}, actual=${String(tooltipText)}`,
          );
        }
        if (actualSide !== expectedSide) {
          throw new Error(
            `侧栏按钮 Tooltip 方向异常：expected=${expectedSide}, actual=${String(actualSide)}`,
          );
        }
      };
      await expectTooltip('top', () => btn.hover());
      await page.mouse.move(0, 0);
      await page.waitForTimeout(50);
      await page.keyboard.press('Shift');
      await expectTooltip('top', () => btn.focus());
      await page.screenshot({ path: path.join(shots, 'c0-sidebar-expanded.png') });

      // 2) 从会话页一键点击直达插件详情「设置」配置面板
      await btn.click();
      const detail = page.locator(`[data-plugin-detail="${plugin}"]`);
      const panel = detail.locator('[data-skill-folder-page]');
      await panel.waitFor({ state: 'visible', timeout: 30000 });

      // 3) 已在配置页内再次点击保持幂等
      await btn.click();
      await page.waitForTimeout(300);
      if (!(await panel.isVisible())) {
        throw new Error('重复点击侧栏快捷按钮后配置面板丢失');
      }

      // 4) 切回非插件页后用键盘 Enter 触发直达
      await clickLabel(page, LABELS.newSession, false);
      await page.waitForTimeout(500);
      await btn.focus();
      await page.keyboard.press('Enter');
      await panel.waitFor({ state: 'visible', timeout: 30000 });

      // 5) 收起窄栏态（56px rail）：纵向堆叠、水平居中且不溢出、可点击直达
      const toggle = page.locator('[data-sidebar-toggle]').first();
      await toggle.click();
      const railEntry = page.locator('.sf-sidebar-entry[data-rail="rail"]').first();
      await railEntry.waitFor({ state: 'visible', timeout: 10000 });
      await page.waitForTimeout(300);
      const railMetrics = await railEntry.evaluate((node) => {
        const btnEl = node.querySelector('[data-skill-folder-sidebar-action]');
        const btnRect = btnEl?.getBoundingClientRect();
        const sidebarEl =
          node.closest('[data-slot="sidebar"]')?.firstElementChild ??
          node.closest('[class*="footArea"]');
        const sidebarRect = sidebarEl?.getBoundingClientRect();
        const win = globalThis as unknown as {
          getComputedStyle?: (el: unknown) => { flexDirection?: string };
        };
        const footerActions = node.closest('[class*="footerActions"]');
        const flexDirection =
          footerActions && win.getComputedStyle
            ? win.getComputedStyle(footerActions).flexDirection
            : '';
        return {
          btnLeft: btnRect ? Math.round(btnRect.left) : -1,
          btnRight: btnRect ? Math.round(btnRect.right) : -1,
          sidebarLeft: sidebarRect ? Math.round(sidebarRect.left) : -1,
          sidebarRight: sidebarRect ? Math.round(sidebarRect.right) : -1,
          flexDirection,
        };
      });
      if (
        railMetrics.btnLeft < railMetrics.sidebarLeft - 1 ||
        railMetrics.btnRight > railMetrics.sidebarRight + 1
      ) {
        throw new Error(`收起窄栏态下按钮横向溢出：${JSON.stringify(railMetrics)}`);
      }
      await expectTooltip('right', () => btn.hover());
      await page.mouse.move(0, 0);
      await page.screenshot({ path: path.join(shots, 'c0-sidebar-rail.png') });
      await clickLabel(page, LABELS.newSession, false);
      await page.waitForTimeout(400);
      await btn.click();
      await panel.waitFor({ state: 'visible', timeout: 30000 });
      // 恢复侧边栏展开态
      await toggle.click();
      await page.waitForTimeout(400);

      // 6) 深色主题（跟随系统深色配色）与中英文切换核对
      const parseRgbLuminance = (color: string): number => {
        const match = /rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/.exec(color);
        if (!match) return Number.NaN;
        return 0.2126 * Number(match[1]) + 0.7152 * Number(match[2]) + 0.0722 * Number(match[3]);
      };
      const readColorSample = () =>
        btn.evaluate((node) => {
          const win = globalThis as unknown as {
            document?: {
              createElement: (tag: string) => {
                style: { color: string; position: string; visibility: string };
                remove: () => void;
              };
              body?: { appendChild: (el: unknown) => void };
            };
            getComputedStyle?: (el: unknown) => { color?: string };
          };
          const resolveToken = (token: string): string => {
            const doc = win.document;
            if (!doc?.body || !win.getComputedStyle) return '';
            const probe = doc.createElement('span');
            probe.style.position = 'fixed';
            probe.style.visibility = 'hidden';
            probe.style.color = `var(${token})`;
            doc.body.appendChild(probe);
            const resolved = win.getComputedStyle(probe).color ?? '';
            probe.remove();
            return resolved;
          };
          return {
            buttonColor: win.getComputedStyle?.(node).color ?? '',
            menuIconColor: resolveToken('--dsw-alias-menu-icon'),
            secondaryColor: resolveToken('--dsw-alias-label-secondary'),
          };
        });
      const lightSample = await readColorSample();
      const lightColor = lightSample.buttonColor;
      if (
        lightSample.buttonColor === '' ||
        lightSample.buttonColor !== lightSample.menuIconColor ||
        !(
          parseRgbLuminance(lightSample.buttonColor) < parseRgbLuminance(lightSample.secondaryColor)
        )
      ) {
        throw new Error(
          `浅色主题下按钮图标色未加深至 --dsw-alias-menu-icon：${JSON.stringify(lightSample)}`,
        );
      }
      const initialLang = await page.evaluate(() => {
        const doc = (
          globalThis as unknown as { document?: { documentElement?: { lang?: string } } }
        ).document;
        return doc?.documentElement?.lang ?? '';
      });
      const targetLangLabel = initialLang.toLowerCase().startsWith('zh') ? 'English' : '中文';
      const restoreLangLabel = initialLang.toLowerCase().startsWith('zh') ? '中文' : 'English';
      const expectedSwitched = initialLang.toLowerCase().startsWith('zh')
        ? 'Skill folders'
        : '技能文件夹';

      let switchedAria = '';
      let darkColor = '';
      let darkSample = { buttonColor: '', menuIconColor: '', secondaryColor: '' };
      const switchLanguage = async (label: string) => {
        const settingsDialog = await openSettingsDialog(page);
        await page.waitForTimeout(300);
        const langSelect = settingsDialog
          .locator('select')
          .filter({ hasText: /English|中文/ })
          .first();
        if (await langSelect.count()) {
          await langSelect.selectOption({ label });
        } else {
          const langTrigger = settingsDialog
            .locator('button[aria-haspopup="menu"], button[aria-haspopup="listbox"]')
            .filter({ hasText: /English|中文|简体中文/ })
            .first();
          await langTrigger.waitFor({ state: 'visible', timeout: 10000 });
          await langTrigger.click();
          const menu = page.locator('[role="menu"], [role="listbox"]').first();
          await menu.waitFor({ state: 'visible', timeout: 10000 });
          await page.waitForTimeout(200);
          const option = menu
            .locator('[role="menuitem"], [role="option"], [role="menuitemradio"]')
            .filter({ hasText: new RegExp(label, 'i') })
            .first();
          await option.waitFor({ state: 'visible', timeout: 10000 });
          await option.click();
        }
        await page.waitForTimeout(400);
        await page.keyboard.press('Escape');
        await settingsDialog.waitFor({ state: 'hidden', timeout: 10000 });
      };

      try {
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.waitForTimeout(300);
        await switchLanguage(targetLangLabel);
        await page
          .locator(`[data-skill-folder-sidebar-action][aria-label="${expectedSwitched}"]`)
          .first()
          .waitFor({ state: 'visible', timeout: 10000 });

        switchedAria = (await btn.getAttribute('aria-label')) ?? '';
        darkSample = await readColorSample();
        darkColor = darkSample.buttonColor;
        await page.screenshot({ path: path.join(shots, 'c0-sidebar-dark-switched.png') });
        if (switchedAria !== expectedSwitched) {
          throw new Error(
            `切换语言后侧栏按钮无障碍名称未更新：expected=${expectedSwitched}, actual=${switchedAria}`,
          );
        }
        if (
          darkColor === '' ||
          darkColor === lightColor ||
          darkColor !== darkSample.menuIconColor ||
          !(
            parseRgbLuminance(darkSample.buttonColor) > parseRgbLuminance(darkSample.secondaryColor)
          )
        ) {
          throw new Error(
            `深色主题下按钮图标色未按 --dsw-alias-menu-icon 自适应：light=${JSON.stringify(lightSample)}, dark=${JSON.stringify(darkSample)}`,
          );
        }
      } finally {
        await page.emulateMedia({ colorScheme: 'light' });
        await page.waitForTimeout(300);
        await switchLanguage(restoreLangLabel);
        await page
          .locator(`[data-skill-folder-sidebar-action][aria-label="${expandedMetrics.ariaLabel}"]`)
          .first()
          .waitFor({ state: 'visible', timeout: 10000 });
        await page.waitForTimeout(400);
      }

      return {
        expandedMetrics,
        tooltipText,
        railMetrics,
        switchedAria,
        lightColor,
        lightSample,
        darkColor,
        darkSample,
      };
    });

    await check('C1 插件页：被测插件已安装且启用', async () => {
      await openPluginsPage(page);
      await page.locator('[data-mine-group="installed"]').first().waitFor({ timeout: 60000 });
      const { card, detail } = await openPackageDetail(page);
      const toggle = detail.getByRole('switch');
      if (!(await toggle.count())) throw new Error(`${plugin} 没有启用开关`);
      const enabled = (await toggle.first().getAttribute('aria-checked')) === 'true';
      await page.screenshot({ path: path.join(shots, 'c1-plugins.png'), fullPage: true });
      if (!enabled) throw new Error(`${plugin} 的启用开关为关闭状态`);
      const icons = await card.locator('img').evaluateAll((nodes) =>
        nodes.map((node) => ({
          src: node.getAttribute('src') ?? '',
          width: (node as unknown as { naturalWidth?: number }).naturalWidth ?? 0,
        })),
      );
      const icon = icons.find((entry) => entry.width > 0);
      if (icon === undefined) {
        throw new Error(`${plugin} 卡片没有可显示的图标：${JSON.stringify(icons)}`);
      }
      return { plugin, listed: true, enabled, icon: icon.src.slice(0, 80) };
    });

    await check('C2 插件详情「设置」标签页：直接在包含的组件上方渲染配置面板', async () => {
      const detail = await openBundleSettings(page);
      const pageRoot = detail.locator('[data-skill-folder-page]');
      const create = await buttonByLabel(detail, LABELS.createFolder);
      if (!(await create.isVisible())) throw new Error('「新建文件夹」按钮不可见');
      const ungrouped = detail.locator('[data-ungrouped]');
      await ungrouped.waitFor({ state: 'visible', timeout: 30000 });
      const rowConfigureCount = await detail
        .locator('button')
        .filter({ hasText: new RegExp(withNames(LABELS.configure).join('|')) })
        .count();
      if (rowConfigureCount > 0) {
        throw new Error(`不应保留多余的组件行配置入口（count=${rowConfigureCount}）`);
      }
      const positionCheck = await detail.evaluate(
        (root, componentLabels) => {
          type NodeLike = {
            textContent?: string | null;
            compareDocumentPosition(other: NodeLike): number;
          };
          const rootLike = root as unknown as {
            querySelector(selector: string): NodeLike | null;
            querySelectorAll(selector: string): Iterable<NodeLike>;
          };
          const configEl = rootLike.querySelector('[data-plugin-config]');
          const headings = Array.from(rootLike.querySelectorAll('h2, h3, h4'));
          const compHeading = headings.find((el) =>
            componentLabels.some((label) => (el.textContent ?? '').includes(label)),
          );
          if (!configEl || !compHeading) {
            return { ok: false, reason: 'missing-node' };
          }
          // Node.DOCUMENT_POSITION_FOLLOWING === 4
          const before = Boolean(configEl.compareDocumentPosition(compHeading) & 4);
          return { ok: before, reason: before ? 'ok' : 'config-after-components' };
        },
        LABELS.components as readonly string[],
      );
      if (!positionCheck.ok) {
        throw new Error(`配置面板未位于「包含的组件」上方：${JSON.stringify(positionCheck)}`);
      }
      const overflow = await pageRoot.evaluate((node) => ({
        scrollWidth: node.scrollWidth,
        clientWidth: node.clientWidth,
      }));
      if (overflow.scrollWidth > overflow.clientWidth + 1) {
        throw new Error(`配置面板存在横向溢出：${JSON.stringify(overflow)}`);
      }
      await page.screenshot({ path: path.join(shots, 'c2-page.png'), fullPage: true });
      return {
        page: await pageRoot.count(),
        createButton: LABELS.createFolder[0],
        ungrouped: await ungrouped.getAttribute('aria-label'),
        overflow,
      };
    });

    await check('C3 新建文件夹并输入名称', async () => {
      const create = await buttonByLabel(page, LABELS.createFolder);
      await create.click();
      const card = page.locator('[data-folder-card]').first();
      await card.waitFor({ state: 'visible', timeout: 10000 });
      const name = `rdt-${Date.now().toString(36).slice(-5)}`;
      const input = await fieldByLabel(page, LABELS.folderName);
      await input.click();
      await input.fill(name);
      await page.waitForTimeout(500);
      const value = await input.inputValue();
      if (value !== name) throw new Error(`名称输入框内容为 ${value}，期望 ${name}`);
      const renamed = page.locator(`[data-folder-card="${name}"]`);
      await renamed.waitFor({ state: 'visible', timeout: 10000 });
      await page.screenshot({ path: path.join(shots, 'c3-folder.png'), fullPage: true });
      return { folders: await page.locator('[data-folder-card]').count(), name };
    });

    await check('C4 配置页：数值字段存在且带默认值', async () => {
      const options = page.locator('[data-skill-folder-options]');
      await options.waitFor({ state: 'visible', timeout: 30000 });
      const limit = await fieldByLabel(page, LABELS.defaultLimit);
      const maxLength = await fieldByLabel(page, LABELS.descriptionMaxLength);
      const values = {
        defaultLimit: await limit.inputValue(),
        descriptionMaxLength: await maxLength.inputValue(),
      };
      if (!/^\d+$/.test(values.defaultLimit)) {
        throw new Error(`默认返回数量不是整数：${values.defaultLimit}`);
      }
      if (!/^\d+$/.test(values.descriptionMaxLength)) {
        throw new Error(`摘要长度上限不是整数：${values.descriptionMaxLength}`);
      }
      for (const [label, field] of [
        ['默认返回数量', limit],
        ['摘要长度上限', maxLength],
      ] as const) {
        if ((await field.getAttribute('inputmode')) !== 'numeric') {
          throw new Error(`${label} 不是数值输入`);
        }
      }
      await page.screenshot({ path: path.join(shots, 'c4-options.png'), fullPage: true });
      return values;
    });

    await check('C5 未分组技能来自技能列表路由', async () => {
      const ungrouped = page.locator('[data-ungrouped]');
      await ungrouped.waitFor({ state: 'visible', timeout: 30000 });
      if (await page.locator('[data-skill-folder-page] [role="alert"]').count()) {
        const text = await page
          .locator('[data-skill-folder-page] [role="alert"]')
          .first()
          .innerText();
        throw new Error(`配置页报告错误：${text}`);
      }
      const chips = ungrouped.locator('[data-skill-chip]');
      await chips.first().waitFor({ state: 'visible', timeout: 30000 });
      const count = await chips.count();
      if (count === 0) throw new Error('未分组区域没有技能条目');
      const first = await chips.first().getAttribute('data-skill-chip');
      await page.screenshot({ path: path.join(shots, 'c5-chips.png'), fullPage: true });
      return { chips: count, first };
    });

    const moved = { folder: '', skill: '' };

    await check('C6 「移动到」菜单：键盘把技能移入文件夹', async () => {
      moved.folder =
        (await page.locator('[data-folder-card]').first().getAttribute('data-folder-card')) ?? '';
      moved.skill =
        (await page
          .locator('[data-ungrouped] [data-skill-chip]')
          .first()
          .getAttribute('data-skill-chip')) ?? '';
      if (moved.folder === '' || moved.skill === '') throw new Error('缺少文件夹或未分组技能');
      const trigger = page.locator(`[data-skill-move="${moved.skill}"]`);
      if ((await trigger.evaluate((node) => node.tagName)) !== 'BUTTON') {
        throw new Error('「移动到」控件不是菜单按钮');
      }
      await trigger.focus();
      await page.keyboard.press('Enter');
      const menu = page.getByRole('menu');
      await menu.waitFor({ state: 'visible', timeout: 5000 });
      const items = await menu.getByRole('menuitem').allInnerTexts();
      if (
        !items.some((text) => (LABELS.moveToUngrouped as readonly string[]).includes(text.trim()))
      ) {
        throw new Error(`菜单缺少未分组项：${JSON.stringify(items)}`);
      }
      if (!items.some((text) => text.trim() === moved.folder)) {
        throw new Error(`菜单缺少文件夹 ${moved.folder}：${JSON.stringify(items)}`);
      }
      await page.screenshot({ path: path.join(shots, 'c6-menu.png') });
      for (let step = 0; step < items.length; step += 1) {
        const focused = await page.evaluate(
          () =>
            (
              globalThis as unknown as {
                document?: { activeElement?: { textContent?: string | null } | null };
              }
            ).document?.activeElement?.textContent?.trim() ?? '',
        );
        if (focused === moved.folder) break;
        await page.keyboard.press('ArrowDown');
      }
      await page.keyboard.press('Enter');
      await menu.waitFor({ state: 'hidden', timeout: 5000 });
      await page
        .locator(`[data-folder-card="${moved.folder}"] [data-skill-chip="${moved.skill}"]`)
        .waitFor({ state: 'visible', timeout: 5000 });
      const label = (await trigger.innerText()).trim();
      if (label !== moved.folder) throw new Error(`触发按钮显示 ${label}，期望 ${moved.folder}`);
      return { ...moved, items };
    });

    await check('C7 「移动到」菜单：Esc 关闭，鼠标移回未分组', async () => {
      const trigger = page.locator(`[data-skill-move="${moved.skill}"]`);
      const menu = page.getByRole('menu');
      await trigger.click();
      await menu.waitFor({ state: 'visible', timeout: 5000 });
      const selected = await menu
        .locator('[aria-checked="true"], [aria-current="true"], [aria-selected="true"]')
        .allInnerTexts();
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'hidden', timeout: 5000 });
      await page
        .locator(`[data-folder-card="${moved.folder}"] [data-skill-chip="${moved.skill}"]`)
        .waitFor({ state: 'visible', timeout: 5000 });
      await trigger.click();
      await menu.waitFor({ state: 'visible', timeout: 5000 });
      for (const name of LABELS.moveToUngrouped) {
        const item = menu.getByRole('menuitem', { name, exact: true });
        if (await item.count()) {
          await item.first().click();
          break;
        }
      }
      await menu.waitFor({ state: 'hidden', timeout: 5000 });
      await page
        .locator(`[data-ungrouped] [data-skill-chip="${moved.skill}"]`)
        .waitFor({ state: 'visible', timeout: 5000 });
      return { skill: moved.skill, selected };
    });

    await check('C8 单列全宽布局、折叠重排与窄屏无横向溢出', async () => {
      const create = await buttonByLabel(page, LABELS.createFolder);
      await create.click();
      const secondName = `rdt-2-${Date.now().toString(36).slice(-5)}`;
      const secondInput = page.locator('[data-folder-name-index="1"]');
      await secondInput.waitFor({ state: 'visible', timeout: 10000 });
      await secondInput.fill(secondName);
      await page.locator(`[data-folder-card="${secondName}"]`).waitFor({
        state: 'visible',
        timeout: 10000,
      });

      const readBoxes = async () =>
        page.evaluate(() => {
          type DomRect = { x: number; y: number; width: number; height: number };
          type DomEl = {
            scrollWidth: number;
            clientWidth: number;
            dataset?: { folderCard?: string };
            getBoundingClientRect: () => DomRect;
          };
          type DomDoc = {
            documentElement: DomEl;
            querySelector: (selector: string) => DomEl | null;
            querySelectorAll: (selector: string) => Iterable<DomEl>;
          };
          const doc = (globalThis as unknown as { document: DomDoc }).document;
          const pageEl = doc.querySelector('[data-skill-folder-page]');
          const ungroupedEl = doc.querySelector('[data-ungrouped]');
          const cardEls = Array.from(doc.querySelectorAll('[data-folder-card]'));
          const rectOf = (el: DomEl) => {
            const rect = el.getBoundingClientRect();
            return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
          };
          return {
            docOverflow: doc.documentElement.scrollWidth - doc.documentElement.clientWidth,
            pageOverflow: pageEl ? pageEl.scrollWidth - pageEl.clientWidth : -1,
            ungrouped: ungroupedEl ? rectOf(ungroupedEl) : null,
            cards: cardEls.map((el) => ({
              name: el.dataset?.folderCard ?? '',
              ...rectOf(el),
            })),
          };
        });

      const desktop = await readBoxes();
      if (desktop.ungrouped === null || desktop.cards.length < 2) {
        throw new Error(`缺少卡片或未分组区域：${JSON.stringify(desktop)}`);
      }
      for (const card of desktop.cards) {
        if (Math.abs(card.width - desktop.ungrouped.width) > 1) {
          throw new Error(
            `卡片 ${card.name} 宽度 ${card.width} 与未分组区域宽度 ${desktop.ungrouped.width} 不一致`,
          );
        }
        if (Math.abs(card.x - desktop.ungrouped.x) > 1) {
          throw new Error(
            `卡片 ${card.name} 左边缘 ${card.x} 与未分组区域左边缘 ${desktop.ungrouped.x} 不对齐`,
          );
        }
      }
      const gaps: number[] = [];
      for (let i = 1; i < desktop.cards.length; i += 1) {
        const prev = desktop.cards[i - 1];
        const curr = desktop.cards[i];
        if (!prev || !curr) continue;
        const gap = Math.round((curr.y - (prev.y + prev.height)) * 10) / 10;
        gaps.push(gap);
        if (gap < 10 || gap > 16) {
          throw new Error(`卡片 ${prev.name} 与 ${curr.name} 纵向间距异常：${gap}px`);
        }
      }
      if (desktop.docOverflow > 1 || desktop.pageOverflow > 1) {
        throw new Error(
          `桌面视口出现横向溢出：doc=${desktop.docOverflow}px, page=${desktop.pageOverflow}px`,
        );
      }
      await page.screenshot({ path: path.join(shots, 'c8-layout.png'), fullPage: true });

      const firstCardBefore = desktop.cards[0];
      const secondCardBefore = desktop.cards[1];
      if (!firstCardBefore || !secondCardBefore) throw new Error('卡片数量不足');
      const collapseBtn = page.locator(`[data-folder-collapse="${firstCardBefore.name}"]`);
      await collapseBtn.click();
      await page
        .locator(`[data-folder-members="${firstCardBefore.name}"]`)
        .waitFor({ state: 'hidden', timeout: 5000 });
      const collapsed = await readBoxes();
      const firstCardAfter = collapsed.cards[0];
      const secondCardAfter = collapsed.cards[1];
      if (!firstCardAfter || !secondCardAfter) throw new Error('折叠后卡片缺失');
      if (firstCardAfter.height >= firstCardBefore.height) {
        throw new Error(
          `折叠后首卡高度未收缩：${firstCardBefore.height} -> ${firstCardAfter.height}`,
        );
      }
      if (secondCardAfter.y >= secondCardBefore.y) {
        throw new Error(`折叠后次卡未上移：${secondCardBefore.y} -> ${secondCardAfter.y}`);
      }
      await collapseBtn.click();
      await page
        .locator(`[data-folder-members="${firstCardBefore.name}"]`)
        .waitFor({ state: 'visible', timeout: 5000 });

      await page.setViewportSize({ width: 320, height: 800 });
      await page.waitForTimeout(200);
      const mobile = await readBoxes();
      await page.screenshot({ path: path.join(shots, 'c8-layout-320.png'), fullPage: true });
      await page.setViewportSize({ width: 1280, height: 1000 });
      await page.waitForTimeout(100);
      if (mobile.pageOverflow > 1) {
        throw new Error(`320px 窄屏配置页出现横向溢出：page=${mobile.pageOverflow}px`);
      }

      return {
        cardCount: desktop.cards.length,
        cardWidth: Math.round(desktop.ungrouped.width),
        gaps,
        collapsedDeltaY: Math.round(secondCardBefore.y - secondCardAfter.y),
        mobilePageOverflow: mobile.pageOverflow,
        mobileDocOverflow: mobile.docOverflow,
      };
    });

    await check('C9 插件详情「设置」标签页：离开丢弃草稿与保存持久化', async () => {
      const detail = await openBundleSettings(page);
      // 1) C3-C8 留有未保存文件夹，切换到其他内置插件再切回后草稿应被丢弃
      const otherEntry = page.locator('[data-mine-group="builtin"] button').first();
      await otherEntry.click();
      await page.waitForTimeout(400);
      await openBundleSettings(page);
      if ((await detail.locator('[data-folder-card]').count()) !== 0) {
        throw new Error('切换插件后未保存草稿未被丢弃');
      }

      // 2) 新建文件夹、移动技能并保存
      const savedName = `rdt-bundle-${Date.now().toString(36).slice(-4)}`;
      await (await buttonByLabel(detail, LABELS.createFolder)).click();
      await (await fieldByLabel(detail, LABELS.folderName)).fill(savedName);
      const firstSkill =
        (await detail
          .locator('[data-ungrouped] [data-skill-chip]')
          .first()
          .getAttribute('data-skill-chip')) ?? '';
      if (!firstSkill) throw new Error('未分组区缺少技能');
      await detail.locator(`[data-skill-move="${firstSkill}"]`).click();
      const menu = page.getByRole('menu');
      await menu.waitFor({ state: 'visible', timeout: 5000 });
      await menu.getByRole('menuitem', { name: savedName, exact: true }).click();
      await menu.waitFor({ state: 'hidden', timeout: 5000 });
      const saveBtnPattern = new RegExp(`^(${LABELS.save.join('|')})$`);
      await (await buttonByLabel(detail, LABELS.save)).click();
      await detail
        .locator('[data-plugin-config] button:disabled')
        .filter({ hasText: saveBtnPattern })
        .first()
        .waitFor({ state: 'visible', timeout: 15000 });

      // 3) 切换其他插件再切回验证持久化
      await otherEntry.click();
      await page.waitForTimeout(400);
      const reopened = await openBundleSettings(page);
      await reopened
        .locator(`[data-folder-card="${savedName}"] [data-skill-chip="${firstSkill}"]`)
        .waitFor({ state: 'visible', timeout: 15000 });
      await page.screenshot({ path: path.join(shots, 'c9-saved.png'), fullPage: true });

      // 4) 清理测试文件夹并保存恢复初始状态
      await reopened.locator(`[data-folder-delete="${savedName}"]`).click();
      await (await buttonByLabel(reopened, LABELS.save)).click();
      await reopened
        .locator('[data-plugin-config] button:disabled')
        .filter({ hasText: saveBtnPattern })
        .first()
        .waitFor({ state: 'visible', timeout: 15000 });
      return { savedName, firstSkill };
    });

    await check('C10 窄视口（<768px）零横向溢出且全局「设置」弹窗无多余入口', async () => {
      // 1) 确认全局「设置」弹窗中未出现多余的技能文件夹导航项
      const dialog = await openSettingsDialog(page);
      const navLabels = (await dialog.locator('nav button').allInnerTexts()).map((text) =>
        text.trim(),
      );
      if (navLabels.some((label) => (LABELS.skillFolders as readonly string[]).includes(label))) {
        throw new Error(`全局「设置」弹窗出现多余入口：${JSON.stringify(navLabels)}`);
      }
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden', timeout: 10000 });

      // 2) 窄视口下验证插件详情「设置」标签页无横向溢出
      await page.setViewportSize({ width: 640, height: 900 });
      await page.waitForTimeout(400);
      try {
        const detail = await openBundleSettings(page);
        const panel = detail.locator('[data-skill-folder-page]');
        const metrics = await panel.evaluate((node) => {
          const docEl = (
            globalThis as unknown as {
              document?: { documentElement?: { scrollWidth: number; clientWidth: number } };
            }
          ).document?.documentElement;
          return {
            panelScroll: node.scrollWidth,
            panelClient: node.clientWidth,
            docScroll: docEl?.scrollWidth ?? 0,
            docClient: docEl?.clientWidth ?? 0,
          };
        });
        if (
          metrics.panelScroll > metrics.panelClient + 1 ||
          metrics.docScroll > metrics.docClient + 1
        ) {
          throw new Error(`窄视口存在横向溢出：${JSON.stringify(metrics)}`);
        }
        await page.screenshot({ path: path.join(shots, 'c10-narrow.png') });
        return { navLabels, metrics };
      } finally {
        await page.setViewportSize({ width: 1280, height: 1000 });
      }
    });

    await check('C11 浏览器控制台与页面零报错', async () => {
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
