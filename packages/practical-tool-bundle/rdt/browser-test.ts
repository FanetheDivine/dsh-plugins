#!/usr/bin/env node
// 真机测试浏览器驱动：读取隔离状态 JSON，用 Playwright 打开 GUI，校验状态路由、探针、配置面板、权限切换与既有界面。
// env：RDT_HEADLESS=0 显示浏览器；RDT_SHOTS 截图目录，默认 profile 目录下的 shots。
// 结果写入 browser-results.json，全部通过时退出码为 0。

import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { chromium, type Locator, type Page } from 'playwright';

import {
  formatMockText,
  formatMockToolCall,
  formatMockTurn,
} from '../../../.agents/skills/real-device-test/scripts/mock-directive.ts';
import {
  assertIsolationInvariants,
  readRdtState,
  resolveStateTarget,
  toSlashPath,
} from '../../../.agents/skills/real-device-test/scripts/rdt-lib.ts';

/** 浏览器回调最小 DOM 类型声明（仅用于 `page.evaluate`/`page.waitForFunction` 静态检查，不向 `tsconfig.scripts.json` 引入 `dom` 库）。 */
interface BrowserRect {
  readonly top: number;
  readonly left: number;
  readonly right: number;
  readonly height: number;
  readonly width: number;
}

interface BrowserDomElement {
  readonly innerText: string;
  readonly textContent: string | null;
  readonly lastElementChild: BrowserDomElement | null;
  readonly firstElementChild: BrowserDomElement | null;
  readonly previousElementSibling: BrowserDomElement | null;
  readonly children: ArrayLike<BrowserDomElement>;
  readonly style: Record<string, string>;
  scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly complete?: boolean;
  readonly naturalWidth?: number;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  closest(selector: string): BrowserDomElement | null;
  querySelector(selector: string): BrowserDomElement | null;
  querySelectorAll(selector: string): Iterable<BrowserDomElement> & ArrayLike<BrowserDomElement>;
  getBoundingClientRect(): BrowserRect;
  appendChild(child: BrowserDomElement): BrowserDomElement;
  remove(): void;
  blur(): void;
}

type HTMLElement = BrowserDomElement;

interface BrowserStyleDeclaration {
  readonly width: string;
  readonly height: string;
  readonly color: string;
  readonly backgroundColor: string;
  readonly content: string;
  readonly columnGap: string;
  readonly gap: string;
  readonly animationName: string;
  readonly transitionDuration: string;
  readonly fontWeight: string;
  readonly fontSize: string;
  readonly marginTop: string;
  readonly textDecorationLine: string;
  readonly display: string;
  readonly flexDirection: string;
  readonly borderTopWidth: string;
  readonly borderLeftWidth: string;
  readonly paddingLeft: string;
}

declare const document: {
  readonly body: BrowserDomElement;
  readonly documentElement: BrowserDomElement;
  readonly activeElement: BrowserDomElement | null;
  getElementById(id: string): BrowserDomElement | null;
  querySelector(selector: string): BrowserDomElement | null;
  querySelectorAll(selector: string): Iterable<BrowserDomElement> & ArrayLike<BrowserDomElement>;
  createElement(tagName: string): BrowserDomElement;
  elementFromPoint(x: number, y: number): BrowserDomElement | null;
};

declare function getComputedStyle(
  element: BrowserDomElement,
  pseudoElt?: string | null,
): BrowserStyleDeclaration;

/** 帮助文本。 */
const HELP = [
  '使用 Playwright 驱动 Chrome 对隔离 GUI 执行组合包全量前端真机用例，结果写入 browser-results.json。',
  '用法: node .agents/skills/real-device-test/scripts/browser-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_HEADLESS=0 时显示浏览器窗口。',
].join('\n');

let stateOpt: string | undefined;
let profileOpt: string | undefined;
const cliArgs = process.argv.slice(2);
for (let i = 0; i < cliArgs.length; i += 1) {
  const arg = cliArgs[i] ?? '';
  if (arg === '--state') {
    const value = cliArgs[i + 1];
    if (!value?.trim()) {
      process.stderr.write('错误：--state 需要参数\n');
      process.exit(1);
    }
    stateOpt = value;
    i += 1;
  } else if (arg === '--profile') {
    const value = cliArgs[i + 1];
    if (!value?.trim()) {
      process.stderr.write('错误：--profile 需要参数\n');
      process.exit(1);
    }
    profileOpt = value;
    i += 1;
  } else if (arg === '-h' || arg === '--help') {
    process.stdout.write(`${HELP}\n`);
    process.exit(0);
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
if (!state.guiUrl) {
  const targetFlag = profileOpt
    ? `--profile ${state.profile}`
    : `--state "${toSlashPath(stateFile)}"`;
  throw new Error(
    `错误：状态文件缺少 guiUrl (${toSlashPath(stateFile)})，请先运行 node .agents/skills/real-device-test/scripts/gui-up.ts ${targetFlag}`,
  );
}

const root = state.profileDir;
const url = state.guiUrl;
const DSH_HOME = state.dshHome;
const WORKSPACE = state.workspace;

const shots = process.env.RDT_SHOTS ?? join(root, 'shots');
mkdirSync(shots, { recursive: true });

/** GUI 的中英文标签，按顺序尝试，取第一个存在的。 */
const LABELS = {
  welcome: ['继续', 'Continue'],
} as const;

interface CaseResult {
  label: string;
  status: 'PASS' | 'FAIL' | 'INFO';
  detail?: unknown;
  error?: string;
}

const results: CaseResult[] = [];

/** 供人工审查的搜索工具展示会话。 */
let showcase: { readonly sessionKey: string; readonly prompt: string } | undefined;

/** 供人工审查的目录/文件链接验证会话（Spec 2）。 */
let dirLinkShowcase:
  | { readonly sessionKey: string; readonly dirPath: string; readonly filePath: string }
  | undefined;

/** 供人工审查的 15 秒等待中断验证命令（Spec 3）。 */
const continueAbortCommand =
  process.platform === 'win32'
    ? formatMockToolCall('pwsh', { command: 'Start-Sleep -Seconds 15' })
    : formatMockToolCall('bash', { command: 'sleep 15' });

/** 运行一条用例并记录结果。 */
async function check(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    const detail = await fn();
    results.push({ label, status: 'PASS', detail });
    console.log('PASS', label, JSON.stringify(detail ?? {}));
  } catch (err) {
    const msg = err instanceof Error ? (err.stack ?? err.message) : String(err);
    results.push({ label, status: 'FAIL', error: msg });
    console.error('FAIL', label, msg);
  }
}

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

const browser = await chromium.launch({
  channel: 'chrome',
  headless: process.env.RDT_HEADLESS !== '0',
});
const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
const page = await context.newPage();
page.setDefaultTimeout(20000);

/** 探针快照最小类型描述。 */
interface ProbeFeatures {
  slimShadowsRegistered: number;
  slimShadowsReleased: number;
  jobShadowsRegistered: number;
  workdirShadowsRegistered: number;
  searchShadowsRegistered?: number;
  searchShadowsReused?: number;
  bashMounts: number;
  bashDecorations: number;
  bashUnmounts: number;
}

interface ProbeSnapshot {
  activeListeners: number;
  toolsChangeEvents: number;
  suppressedEvents: number;
  batchesScheduled: number;
  batchesFlushed: number;
  listenerRuns: number;
  maxListenersPerBatch: number;
  syncDurationMaxMs: number;
  flushDurationMaxMs: number;
  errors: number;
  syncs: Record<string, number>;
  features: ProbeFeatures;
}

interface RequestToolDef {
  name: string;
  description?: string;
  parameters?: {
    properties?: Record<string, unknown>;
    required?: string[];
  };
}

/** 页面内的同源请求；返回状态码、内容类型、原文与 JSON。 */
const api = (
  reqPath: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
): Promise<{
  status: number;
  contentType: string;
  text: string;
  // biome-ignore lint/suspicious/noExplicitAny: dynamic JSON response from host API routes
  body: any;
}> =>
  page.evaluate(
    async ({ reqPath: target, init: reqInit }) => {
      const response = await fetch(target, {
        credentials: 'same-origin',
        cache: 'no-store',
        ...(reqInit?.method ? { method: reqInit.method } : {}),
        ...(reqInit?.headers ? { headers: reqInit.headers } : {}),
        ...(reqInit?.body !== undefined ? { body: reqInit.body } : {}),
      });
      const text = await response.text();
      let body: unknown = null;
      try {
        body = JSON.parse(text);
      } catch {
        // 非 JSON 回答保留原文
      }
      return {
        status: response.status,
        contentType: response.headers.get('content-type') ?? '',
        text,
        body,
      };
    },
    { reqPath, init },
  );

/** 探针路由请求；body 为空时 GET，否则 POST JSON。 */
async function probeRequest(body?: Record<string, unknown>) {
  return api(
    '/api/dsh-practical-tools/agent-optimization/probe',
    body === undefined
      ? undefined
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
}

/** 读取探针快照；失败时抛出带响应原文的错误。 */
async function readProbe(): Promise<ProbeSnapshot> {
  const answer = await probeRequest();
  if (answer.status !== 200 || answer.body?.ok !== true || answer.body?.probe === undefined) {
    throw new Error(`探针读取失败：HTTP ${answer.status} ${answer.text.slice(0, 200)}`);
  }
  return answer.body.probe as ProbeSnapshot;
}

/** 轮询探针直到断言条件成立。 */
async function waitForProbe(
  predicate: (probe: ProbeSnapshot) => boolean,
  timeout = 15000,
): Promise<ProbeSnapshot> {
  const deadline = Date.now() + timeout;
  let last: ProbeSnapshot | undefined;
  while (Date.now() < deadline) {
    last = await readProbe();
    if (predicate(last)) return last;
    await page.waitForTimeout(200);
  }
  throw new Error(`探针条件未满足，最后快照：${JSON.stringify(last)}`);
}

/** 新建空白会话、选择测试工作区并等待输入框可用。 */
async function selectWorkspaceDraft() {
  const newButton = page
    .locator('button[aria-label="新建会话"]')
    .filter({ hasText: '新会话' })
    .first();
  if (await newButton.count()) {
    await newButton.click();
  } else {
    await page.keyboard.press('Control+Alt+N');
  }
  await page.waitForTimeout(1500);
  const placeholder = page.getByText('描述你想要构建的内容');
  if (!(await placeholder.isVisible().catch(() => false))) {
    const trigger = page.getByRole('button', { name: '选择工作区' });
    if (await trigger.count()) {
      await trigger.first().click();
      await page.waitForTimeout(600);
      const item = page.getByRole('menuitem').filter({ hasNotText: '添加工作区' }).first();
      if (await item.count()) await item.click();
      await page.waitForTimeout(500);
    }
    if ((await page.locator('[data-composer-input]').count()) > 0) {
      await clearComposer(page);
    }
  }
  await placeholder.waitFor({ state: 'visible', timeout: 15000 });
}

/** 读取覆盖模式下展开的右侧栏面板左缘；未覆盖或面板收起时返回 null。 */
async function overlayCoverLeft(targetPage: Page): Promise<number | null> {
  return targetPage.evaluate(() => {
    const frame = document.querySelector('div:has(> [data-rightbar-col])');
    if (frame === null || frame.getAttribute('data-ptb-rightbar-overlay') !== 'on') return null;
    const panel = document.querySelector('[data-sidebar-right-panel][data-sidebar-right-open]');
    if (panel === null) return null;
    return panel.getBoundingClientRect().left;
  });
}

/** 计算输入框可见区域中不落在引用芯片上的点击点，避开覆盖右侧栏遮挡的区域。 */
async function composerClickPoint(page: Page): Promise<{ x: number; y: number } | null> {
  return page.evaluate(() => {
    const input = document.querySelector('[data-composer-input]');
    if (input === null) return null;
    const box = input.getBoundingClientRect();
    const frame = document.querySelector('div:has(> [data-rightbar-col])');
    const panel =
      frame !== null && frame.getAttribute('data-ptb-rightbar-overlay') === 'on'
        ? document.querySelector('[data-sidebar-right-panel][data-sidebar-right-open]')
        : null;
    const coverLeft = panel === null ? null : panel.getBoundingClientRect().left;
    const maxX = coverLeft === null ? box.right - 12 : Math.min(box.right - 12, coverLeft - 16);
    const y = box.top + box.height / 2;
    for (let x = maxX; x > box.left + 12; x -= 12) {
      const hit = document.elementFromPoint(x, y);
      if (hit === null) continue;
      if (hit.closest('[data-composer-chip]') !== null) continue;
      if (hit === input || hit.closest('[data-composer-input]') !== null) return { x, y };
    }
    return { x: maxX, y };
  });
}

/** 在输入框中键入文本并发送；发送按钮被覆盖右侧栏遮挡时改用回车发送。 */
async function submitPrompt(text: string): Promise<void> {
  const point = await composerClickPoint(page);
  if (point === null) throw new Error('输入框不可见');
  const coverLeft = await overlayCoverLeft(page);
  await page.mouse.click(point.x, point.y);
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    if (index > 0) await page.keyboard.press('Shift+Enter');
    const line = lines[index];
    if (line) await page.keyboard.insertText(line);
  }
  const send = page.getByRole('button', { name: '发送消息' });
  assert.equal(await send.isEnabled(), true, '发送按钮不可用');
  if (coverLeft !== null) await page.keyboard.press('Enter');
  else await send.click();
}

/** 等待定位器匹配数量达到下限。 */
async function waitForLocatorCount(
  locator: Locator,
  minimum: number,
  timeout = 30000,
): Promise<void> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if ((await locator.count()) >= minimum) return;
    await page.waitForTimeout(150);
  }
  throw new Error(`等待元素数量达到 ${minimum} 超时`);
}

/** 读取当前对话滚动容器的位置与最大滚动偏移。 */
async function readChatScrollMetrics(): Promise<{ top: number; floor: number } | null> {
  return page.evaluate(() => {
    const scroller = document.querySelector('[data-conversation-scroll]');
    if (scroller === null) return null;
    return {
      top: scroller.scrollTop,
      floor: Math.max(0, scroller.scrollHeight - scroller.clientHeight),
    };
  });
}

/** 将当前对话滚动容器滚到顶部并等待宿主阅读位置采样稳定。 */
async function scrollChatToTop(): Promise<void> {
  await page.evaluate(() => {
    const scroller = document.querySelector('[data-conversation-scroll]');
    if (scroller !== null) scroller.scrollTop = 0;
  });
  await page.waitForTimeout(900);
}

/** 轮询等待当前对话滚动容器落到最底部。 */
async function assertChatAtBottom(label: string, timeout = 5000): Promise<void> {
  const deadline = Date.now() + timeout;
  let last: { top: number; floor: number } | null = null;
  while (Date.now() < deadline) {
    last = await readChatScrollMetrics();
    if (last !== null && last.top >= last.floor - 2) return;
    await page.waitForTimeout(150);
  }
  throw new Error(`${label} 未滚动到对话底部：${JSON.stringify(last)}`);
}

/** 从携带指定工具调用的最后一次请求读取工具结果文本与系统提示词。 */
function readToolResults(lastCallId: string): { system: string; resultOf(id: string): string } {
  const lines = readFileSync(join(root, 'requests.jsonl'), 'utf8').trim().split('\n');
  const last = JSON.parse(lines.findLast((line) => line.includes(lastCallId)) ?? '{}') as {
    messages?: { role?: string; toolCallId?: string; content?: { text?: string }[] }[];
  };
  const messages = last.messages ?? [];
  const textOf = (message: (typeof messages)[number]): string =>
    (message.content ?? []).map((block) => block.text ?? '').join('\n');
  return {
    system: messages
      .filter((message) => message.role === 'system')
      .map(textOf)
      .join('\n'),
    resultOf(id) {
      const message = messages.find((m) => m.role === 'tool' && m.toolCallId === id);
      assert(message !== undefined, `缺少工具结果 ${id}`);
      const text = textOf(message);
      assert(!text.includes('unknown tool'), `${id}：${text}`);
      return text;
    },
  };
}

/** 在输入框中发送一条消息并等待 mock provider 完成至少一次请求。 */
async function sendMockPrompt(text: string): Promise<number> {
  const requestsPath = join(root, 'requests.jsonl');
  const countRequests = () =>
    existsSync(requestsPath)
      ? readFileSync(requestsPath, 'utf8')
          .split('\n')
          .filter((line) => line.trim() !== '').length
      : 0;
  const before = countRequests();
  await submitPrompt(text);
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (countRequests() > before) {
      await page.getByText('mock：已收到').last().waitFor({ state: 'visible', timeout: 5000 });
      return countRequests();
    }
    await page.waitForTimeout(200);
  }
  throw new Error('等待 mock provider 响应超时');
}

/** 在新会话草稿中选择指定预设（兼容 DSH 0.4.1 传统模式 / 智能体模式与旧文案）。 */
async function selectPreset(name: '标准模式' | '简洁模式' | 'PTC 模式'): Promise<void> {
  const pattern =
    name === '标准模式'
      ? /传统模式|标准模式|Legacy|Standard/
      : name === 'PTC 模式'
        ? /智能体模式|PTC 模式|Agent/
        : /简洁模式|Concise/;
  const trigger = page
    .locator('button')
    .filter({
      hasText: /传统模式|标准模式|简洁模式|智能体模式|PTC 模式|Legacy|Standard|Agent|Concise/,
    })
    .first();
  await trigger.waitFor({ state: 'visible', timeout: 10000 });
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

/** 轮询直到文件出现；超时抛出错误。 */
async function waitForFile(file: string, timeout = 20000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (!existsSync(file)) {
    if (Date.now() > deadline) throw new Error(`等待文件超时：${file}`);
    await page.waitForTimeout(50);
  }
}

/** 读取最近一次写入的会话文件中的请求工具定义列表；会话写入有延迟时需要轮询。 */
function latestRequestTools(): RequestToolDef[] {
  const base = join(root, 'test-sessions');
  if (!existsSync(base)) return [];
  let latest: string | undefined;
  let latestTime = -1;
  for (const slug of readdirSync(base)) {
    const slugDir = join(base, slug);
    if (!statSync(slugDir).isDirectory()) continue;
    for (const sessionId of readdirSync(slugDir)) {
      const file = join(slugDir, sessionId, 'session.v4.jsonl');
      if (!existsSync(file)) continue;
      const time = statSync(file).mtimeMs;
      if (time > latestTime) {
        latestTime = time;
        latest = file;
      }
    }
  }
  if (latest === undefined) return [];
  let tools: RequestToolDef[] = [];
  for (const line of readFileSync(latest, 'utf8').split('\n')) {
    if (line.trim() === '') continue;
    try {
      const event = JSON.parse(line) as {
        type?: string;
        data?: { header?: { tools?: RequestToolDef[] } };
      };
      if (event.type !== 'request/header') continue;
      tools = (event.data?.header?.tools ?? []).filter((tool) => typeof tool?.name === 'string');
    } catch {
      // 忽略尚未写完的尾部行
    }
  }
  return tools;
}

/** 读取最近一次写入的会话文件中的请求工具名。 */
function latestRequestToolNames(): string[] {
  return latestRequestTools().map((tool) => tool.name);
}

/** 等待最近请求的工具名满足断言条件。 */
async function waitForRequestTools(
  predicate: (names: string[]) => boolean,
  timeout = 15000,
): Promise<string[]> {
  const deadline = Date.now() + timeout;
  let last: string[] = [];
  while (Date.now() < deadline) {
    last = latestRequestToolNames();
    if (predicate(last)) return last;
    await page.waitForTimeout(200);
  }
  throw new Error(`请求工具列表未满足条件：${JSON.stringify(last)}`);
}

/** 读取后端结果并写入真机测试报告，保留结果与截图索引。 */
function writeReport(): void {
  interface BackendRow {
    label?: string;
    status?: string;
    dshVersion?: string;
    profile?: string;
    node?: string;
    platform?: string;
    detail?: unknown;
    error?: string;
  }
  const backendPath = join(root, 'results.json');
  let backend: BackendRow[] = [];
  if (existsSync(backendPath)) {
    try {
      backend = JSON.parse(readFileSync(backendPath, 'utf8')) as BackendRow[];
    } catch {
      backend = [];
    }
  }
  const env: BackendRow = backend.find((row) => row.label === 'ENV') ?? {};
  const cell = (value: unknown): string =>
    String(value ?? '')
      .replaceAll('|', '\\|')
      .replaceAll('\n', ' ');
  const table = (rows: readonly BackendRow[]): string[] => {
    if (rows.length === 0) return ['无。'];
    const lines = ['| 用例 | 结果 | 关键断言 |', '| --- | --- | --- |'];
    for (const row of rows) {
      const detail =
        row.detail !== undefined
          ? JSON.stringify(row.detail)
          : row.error
            ? String(row.error).split('\n')[0]
            : '';
      lines.push(
        `| ${cell(row.label)} | ${cell(row.status)} | \`${cell(detail).slice(0, 300)}\` |`,
      );
    }
    return lines;
  };
  const backendCases = backend.filter((row) => row.status === 'PASS' || row.status === 'FAIL');
  const shotsDir = shots;
  const shotFiles = existsSync(shotsDir)
    ? readdirSync(shotsDir)
        .filter((name) => name.endsWith('.png'))
        .sort()
    : [];
  const lines = [
    '# 真机测试报告',
    '',
    '## 环境',
    `- 宿主版本：${env.dshVersion ?? 'unknown'}`,
    `- profile：${env.profile ?? state.profile}`,
    `- 隔离 DSH_HOME：${DSH_HOME}`,
    `- 隔离测试工作区：${WORKSPACE}`,
    `- Node.js：${env.node ?? process.version}`,
    `- 平台：${env.platform ?? process.platform}`,
    `- 浏览器：Playwright Chrome${process.env.RDT_HEADLESS === '0' ? '（有头）' : '（无头）'}`,
    '- GUI 访问地址：从 profile 的 `gui-run.log` 读取',
    '',
    '## 后端与装载',
    ...table(backendCases),
    '',
    '## 浏览器与路由',
    ...table(results),
    '',
    ...(showcase === undefined && dirLinkShowcase === undefined
      ? []
      : [
          '## 人工审查会话与命令',
          ...(dirLinkShowcase === undefined
            ? []
            : [
                `- Spec 2 目录/文件链接验证会话：\`${dirLinkShowcase.sessionKey}\``,
                `  - 目录链接：\`${dirLinkShowcase.dirPath}\`（点击后打开目录浏览 Tab，重复点击复用同一 Tab）`,
                `  - 文件链接：\`${dirLinkShowcase.filePath}\`（点击后打开文件预览 Tab）`,
                `  - 截图：${join(shotsDir, 'c9-dir-link.png')}`,
              ]),
          `- Spec 3 中途中断继续验证命令：\`${continueAbortCommand}\``,
          '  - 在任意会话输入框粘贴发送后，运行期间点击「停止生成」，再点击输入框右侧继续三角验证继续生成。',
          ...(showcase === undefined
            ? []
            : [
                `- 搜索工具展示会话：\`${showcase.sessionKey}\``,
                `  - 提示词：${showcase.prompt}`,
                `  - 截图：${join(shotsDir, 'e12-showcase.png')}`,
              ]),
          '',
        ]),
    '## 发现的问题',
    ...(results.some((row) => row.status === 'FAIL') || backend.some((row) => row.status === 'FAIL')
      ? ['见上方 FAIL 行与结果 JSON 中的错误栈。']
      : ['无。']),
    '',
    '## 产物',
    `- ${join(root, 'results.json')}`,
    `- ${join(root, 'browser-results.json')}`,
    `- ${join(root, 'report.md')}`,
    `- ${join(root, 'requests.jsonl')}`,
    `- ${join(root, 'gui-run.log')}`,
    ...shotFiles.map((name) => `- ${join(shotsDir, name)}`),
    '',
  ];
  writeFileSync(join(root, 'report.md'), lines.join('\n'));
}

/** 计算颜色里的 alpha；兼容 rgba()、rgb() 与 color(srgb …) 三种写法。 */
function alphaOf(color: string): number {
  const rgb = /rgba?\(([^)]+)\)/.exec(color);
  if (rgb) {
    const parts = (rgb[1] ?? '').split(/[,/\s]+/).filter(Boolean);
    const alpha = parts[3];
    if (parts.length < 4 || alpha === undefined) return 1;
    return alpha.endsWith('%') ? Number.parseFloat(alpha) / 100 : Number(alpha);
  }
  const slash = /\/\s*([0-9.]+)(%?)\s*\)/.exec(color);
  return slash ? Number(slash[1]) / (slash[2] === '%' ? 100 : 1) : 1;
}

/** 创建会话并打开右侧文件页，返回时文件树已渲染。 */
async function openFilesPanel(page: Page): Promise<void> {
  if ((await page.locator('[data-sidebar-right-session]').count()) === 0) {
    await selectWorkspaceDraft();
    await sendMockPrompt('files panel session');
  }
  const expand = page.locator('[data-sidebar-right-expand]');
  if ((await expand.count()) > 0 && (await expand.first().isVisible())) {
    await expand.first().click();
    await page.waitForTimeout(500);
  }
  const guideFiles = page.locator('[data-sidebar-right-guide-entry="files"]');
  if ((await guideFiles.count()) > 0) {
    await guideFiles.first().click();
    await page.waitForTimeout(1000);
  }
  await page
    .locator('li[data-files-entry][data-files-path]')
    .first()
    .waitFor({ state: 'attached', timeout: 15000 });
}

/** 点击输入框可见空白处聚焦，避免点到引用芯片或被覆盖的右侧栏遮挡。 */
async function clickComposer(page: Page): Promise<void> {
  const point = await composerClickPoint(page);
  if (point === null) throw new Error('输入框不可见');
  await page.mouse.click(point.x, point.y);
}

/** 清空输入框草稿。 */
async function clearComposer(page: Page): Promise<void> {
  await clickComposer(page);
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(250);
}

/** 读取输入框草稿正文与引用芯片标签。 */
async function composerSnapshot(page: Page): Promise<{ text: string; chips: string[] }> {
  return page.locator('[data-composer-input]').evaluate((el) => ({
    text: (el as HTMLElement).innerText,
    chips: [...el.querySelectorAll('[data-composer-chip="reference"]')].map(
      (chip) => chip.textContent?.trim() ?? '',
    ),
  }));
}

/** 读取右侧当前选中标签标题。 */
async function activeRightTab(page: Page): Promise<string> {
  return (
    await page
      .locator('[data-sidebar-right-panel] [role="tab"][aria-selected="true"]')
      .first()
      .innerText()
  ).trim();
}

/** 读取文件树行悬停 @ 伪元素的样式边界与热区中心坐标。 */
async function mentionGeometry(row: Locator) {
  const rowDiv = row.locator(':scope > div');
  const action = rowDiv.locator(':scope > button, :scope > span').first();
  const geometry = await action.evaluate((el) => {
    const after = getComputedStyle(el, '::after');
    const actionRect = el.getBoundingClientRect();
    const label = el.lastElementChild ?? el;
    const labelRect = label.getBoundingClientRect();
    const width = Number.parseFloat(after.width);
    const height = Number.parseFloat(after.height);
    const style = getComputedStyle(el);
    const gap = Number.parseFloat(style.columnGap || style.gap) || 6;
    const resolvedWidth = Number.isFinite(width) ? width : 0;
    return {
      content: after.content,
      color: after.color,
      width: resolvedWidth,
      height: Number.isFinite(height) ? height : 0,
      x: labelRect.right + gap + (resolvedWidth || 20) / 2,
      y: actionRect.top + actionRect.height / 2,
      labelRight: labelRect.right,
      actionRight: actionRect.right,
    };
  });
  return { rowDiv, action, geometry };
}

/** 悬停文件树行并把指针移到 @ 热区，返回命中状态与颜色。 */
async function hoverMention(row: Locator) {
  const { rowDiv, action } = await mentionGeometry(row);
  await rowDiv.hover();
  await page.waitForTimeout(150);
  const { geometry } = await mentionGeometry(row);
  await page.mouse.move(geometry.x - 16, geometry.y, { steps: 4 });
  await page.mouse.move(geometry.x, geometry.y, { steps: 4 });
  await page.waitForTimeout(200);
  return {
    action,
    geometry,
    hoverAttr: await action.getAttribute('data-dsh-sft-mention-hover'),
    color: await action.evaluate((el) => getComputedStyle(el, '::after').color),
  };
}

/** 点击文件树行名称右侧 @ 热区插入引用。 */
async function clickMention(row: Locator) {
  const hovered = await hoverMention(row);
  await page.mouse.click(hovered.geometry.x, hovered.geometry.y);
  await page.waitForTimeout(450);
  return hovered;
}

// 截图与用例都会读取这两个按钮；文案来自插件中文字典
const sweepButton = page.locator('button[aria-label="清理会话"]');
const restartButton = page.locator('button[aria-label="重启 DSH"]');

/** 断言侧栏按钮提示立即出现、文案与无障碍名称一致且方向符合侧栏状态。 */
const expectSidebarTooltip = async (
  button: Locator,
  side: string,
  trigger: () => Promise<void>,
): Promise<void> => {
  const label = (await button.getAttribute('aria-label')) ?? '';
  const started = Date.now();
  await trigger();
  const bubble = page.locator('[role="tooltip"]').first();
  await bubble.waitFor({ state: 'visible', timeout: 150 });
  const elapsed = Date.now() - started;
  const count = await page.locator('[role="tooltip"]').count();
  assert(elapsed <= 150, `侧栏提示出现过慢：${elapsed}ms`);
  assert.equal(count, 1, `悬停时应只显示一个提示气泡：${count}`);
  assert.equal((await bubble.textContent())?.trim(), label, '侧栏提示文案与无障碍名称不一致');
  assert.equal(await bubble.getAttribute('data-side'), side, `侧栏提示方向不符：expected=${side}`);
};

const consoleErrors: string[] = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('pageerror', (error) => consoleErrors.push(error.message));

try {
  const resp = await page.goto(url, { waitUntil: 'domcontentloaded' });
  if (resp?.status() !== 200) throw new Error(`打开 GUI 失败：HTTP ${resp?.status()}`);
  await page.waitForTimeout(5000);
  const dismissed = await dismissWelcome(page);
  console.log('GUI 已加载', JSON.stringify({ welcome: dismissed }));

  await check('A3 状态路由报告合并行与全部子能力可用', async () => {
    const answer = await api('/api/dsh-practical-tools/status');
    assert.equal(answer.status, 200, `状态路由返回 HTTP ${answer.status}`);
    const rows = answer.body?.rows ?? {};
    const KEYS = [
      'litePreset',
      'officialFeatures',
      'agentOptimization',
      'experienceOptimization',
      'widgets',
      'sidebarFileTools',
      'keepTerminalMounted',
      'disableTransitions',
      'claudeSkills',
      'reasoningReset',
      'extendTurnFork',
      'classicMarkdown',
      'rightbarOverlay',
      'continueSession',
      'restart',
      'sweeper',
    ];
    for (const key of KEYS) assert.equal(rows[key], true, `rows.${key} 应为 true`);
    assert.deepEqual(
      Object.keys(rows).sort(),
      [...KEYS].sort(),
      `状态路由键集不符：${JSON.stringify(Object.keys(rows))}`,
    );
    return { rows };
  });

  await check('A4 探针路由返回协调与功能计数', async () => {
    const answer = await api('/api/dsh-practical-tools/agent-optimization/probe');
    assert.equal(answer.status, 200, `探针路由返回 HTTP ${answer.status}`);
    const body = answer.body ?? {};
    assert.equal(body.ok, true, '探针路由应回答 ok:true');
    assert.equal(body.available, true, '探针路由应回答 available:true');
    const probe = body.probe ?? {};
    assert.equal(typeof probe.activeListeners, 'number', '探针缺少 activeListeners');
    assert(probe.activeListeners >= 2, `探针活跃监听数为 ${probe.activeListeners}`);
    assert.equal(typeof probe.toolsChangeEvents, 'number', '探针缺少 toolsChangeEvents');
    assert.equal(typeof probe.suppressedEvents, 'number', '探针缺少 suppressedEvents');
    assert.equal(typeof probe.batchesFlushed, 'number', '探针缺少 batchesFlushed');
    assert.equal(typeof probe.syncDurationMaxMs, 'number', '探针缺少 syncDurationMaxMs');
    assert.equal(probe.errors, 0, `探针记录错误数 ${probe.errors}`);
    assert.equal(typeof probe.syncs, 'object', '探针缺少 syncs');
    assert.equal(typeof probe.features, 'object', '探针缺少 features');
    return {
      activeListeners: probe.activeListeners,
      toolsChangeEvents: probe.toolsChangeEvents,
      batchesFlushed: probe.batchesFlushed,
      errors: probe.errors,
    };
  });

  await check('C1 侧栏出现清理会话与重启按钮', async () => {
    await sweepButton.waitFor({ state: 'visible', timeout: 30000 });
    await restartButton.waitFor({ state: 'visible', timeout: 30000 });
    assert.equal(await sweepButton.count(), 1, '清理会话按钮数量不为 1');
    assert.equal(await restartButton.count(), 1, '重启按钮数量不为 1');
    for (const button of [sweepButton, restartButton]) {
      if ((await button.getAttribute('title')) !== null) {
        throw new Error('侧栏按钮不应携带原生 title 属性');
      }
      assert.equal(await button.locator('svg title').count(), 0, '侧栏图标不应包含 SVG title 元素');
      await expectSidebarTooltip(button, 'top', () => button.hover());
      await page.mouse.move(0, 0);
      await page.waitForTimeout(50);
      await page.keyboard.press('Shift');
      await expectSidebarTooltip(button, 'top', () => button.focus());
      await button.evaluate((el) => (el as HTMLElement).blur());
      await page.waitForTimeout(50);
    }
    await page.screenshot({ path: join(shots, 'c1-sidebar.png'), fullPage: true });
    return { sweeper: true, restart: true };
  });

  await check('C2 两个按钮的悬停样式一致', async () => {
    const idle = await sweepButton.evaluate((el) => getComputedStyle(el).backgroundColor);
    assert(alphaOf(idle) < 0.02, `清理会话按钮静止时背景不透明：${idle}`);

    const hovered = async (locator: Locator): Promise<string> => {
      const label = (await locator.getAttribute('aria-label')) ?? '';
      const started = Date.now();
      await locator.hover();
      const bubble = page.locator('[role="tooltip"]').first();
      await bubble.waitFor({ state: 'visible', timeout: 150 });
      const elapsed = Date.now() - started;
      assert(elapsed <= 150, `侧栏提示出现过慢：${elapsed}ms`);
      assert.equal((await bubble.textContent())?.trim(), label, '侧栏提示文案与无障碍名称不一致');
      assert.equal(await bubble.getAttribute('data-side'), 'top', '展开侧栏提示方向应为 top');
      await page.waitForTimeout(200);
      return locator.evaluate((el) => getComputedStyle(el).backgroundColor);
    };
    const sweep = await hovered(sweepButton);
    const restart = await hovered(restartButton);
    const sweepAlpha = alphaOf(sweep);
    const restartAlpha = alphaOf(restart);
    assert(Math.abs(sweepAlpha - 0.12) < 0.03, `清理会话悬停底色 alpha=${sweepAlpha}：${sweep}`);
    assert(Math.abs(restartAlpha - 0.12) < 0.03, `重启悬停底色 alpha=${restartAlpha}：${restart}`);
    assert(
      Math.abs(sweepAlpha - restartAlpha) < 0.01,
      `两个按钮悬停 alpha 不一致：${sweepAlpha} / ${restartAlpha}`,
    );
    await page.screenshot({ path: join(shots, 'c2-hover.png'), fullPage: true });
    return { sweep, restart, alpha: sweepAlpha };
  });

  await check('C3 性能优化关闭侧边栏渐变与过渡动画', async () => {
    await page.waitForSelector('#dsh-perf-optimization-style', {
      state: 'attached',
      timeout: 15000,
    });
    const desktop = await page.evaluate(() => {
      const mobileFlag = document.documentElement.getAttribute('data-dsh-mobile-css');
      const frame = document.querySelector('div:has(> [data-rightbar-col])');
      const wideEl = document.querySelector(
        'div:has(> [data-rightbar-col]) > div:has([data-sidebar-toggle]) [class*="wide"]',
      );
      return {
        mobileFlag,
        hasFrame: frame !== null,
        wideAnimation: wideEl ? getComputedStyle(wideEl).animationName : null,
      };
    });
    assert.equal(desktop.mobileFlag, null, `不应存在 data-dsh-mobile-css：${desktop.mobileFlag}`);
    assert.equal(desktop.hasFrame, true, '找不到宿主三栏布局容器');
    assert.equal(
      desktop.wideAnimation,
      'none',
      `左侧边栏 wide 渐显未关闭：${desktop.wideAnimation}`,
    );

    const sidebarToggle = page.locator('button[data-sidebar-toggle]').first();
    await sidebarToggle.click();
    await page.waitForTimeout(40);
    const collapseTransition = await page.evaluate(() => {
      const frame = document.querySelector('div:has(> [data-rightbar-col])');
      const rootEl = document.querySelector('[data-sidebar-animating]');
      return {
        frameDuration: frame ? getComputedStyle(frame).transitionDuration : null,
        sidebarDuration: rootEl ? getComputedStyle(rootEl).transitionDuration : null,
      };
    });
    assert.equal(
      collapseTransition.frameDuration,
      '0s',
      `主框架列宽过渡未关闭：${collapseTransition.frameDuration}`,
    );
    if (collapseTransition.sidebarDuration !== null) {
      assert.equal(
        collapseTransition.sidebarDuration,
        '0s',
        `左侧边栏宽度过渡未关闭：${collapseTransition.sidebarDuration}`,
      );
    }
    await page.waitForTimeout(220);
    await page.locator('.dsrr-entry[data-rail="rail"]').first().waitFor({
      state: 'visible',
      timeout: 10_000,
    });
    const railLayout = await page.evaluate(() => {
      const actions = document.querySelector('[data-sidebar-collapsed] [class*="footerActions"]');
      return actions ? getComputedStyle(actions).flexDirection : null;
    });
    assert.equal(railLayout, 'column', `窄栏底部动作区未纵向排列：${railLayout}`);
    for (const button of [sweepButton, restartButton]) {
      await expectSidebarTooltip(button, 'right', () => button.hover());
      await page.mouse.move(0, 0);
      await page.waitForTimeout(50);
    }
    await sidebarToggle.click();
    await page.waitForTimeout(150);
    const reopenedWide = await page.evaluate(() => {
      const wideEl = document.querySelector(
        'div:has(> [data-rightbar-col]) > div:has([data-sidebar-toggle]) [class*="wide"]',
      );
      return wideEl ? getComputedStyle(wideEl).animationName : null;
    });
    assert.equal(reopenedWide, 'none', `重新展开左侧边栏仍存在渐显：${reopenedWide}`);

    let drawerResult: {
      maskDuration: string | null;
      colDuration: string | null;
      wideAnimation: string | null;
    };
    await page.setViewportSize({ width: 390, height: 844 });
    try {
      await page.waitForSelector('div:has(> [data-rightbar-col])[data-sidebar-drawer]', {
        state: 'attached',
        timeout: 10000,
      });
      const opener = page.locator('button[data-sidebar-opener]').first();
      if (await opener.isVisible().catch(() => false)) {
        await opener.click();
        await page.waitForTimeout(80);
      }
      const drawer = await page.evaluate(() => {
        const mask = document.querySelector(
          'div:has(> [data-rightbar-col])[data-sidebar-drawer] > [data-sidebar-mask]',
        );
        const col = document.querySelector(
          'div:has(> [data-rightbar-col])[data-sidebar-drawer] > div:has([data-sidebar-toggle])',
        );
        const wideEl = col?.querySelector('[class*="wide"]') ?? null;
        return {
          maskDuration: mask ? getComputedStyle(mask).transitionDuration : null,
          colDuration: col ? getComputedStyle(col).transitionDuration : null,
          wideAnimation: wideEl ? getComputedStyle(wideEl).animationName : null,
        };
      });
      assert.equal(drawer.maskDuration, '0s', `抽屉遮罩过渡未关闭：${drawer.maskDuration}`);
      assert.equal(drawer.colDuration, '0s', `抽屉位移过渡未关闭：${drawer.colDuration}`);
      assert.equal(drawer.wideAnimation, 'none', `抽屉内 wide 渐显未关闭：${drawer.wideAnimation}`);
      await page.screenshot({ path: join(shots, 'c3-sidebar-perf.png'), fullPage: true });
      drawerResult = drawer;
    } finally {
      await page.setViewportSize({ width: 1280, height: 1000 });
      await page.waitForTimeout(200);
    }

    await openFilesPanel(page);
    const rightDockTransition = await page.evaluate(() => {
      const dock = document.querySelector('[data-sidebar-right-panel] [data-dockkit-host="dock"]');
      return dock ? getComputedStyle(dock).transitionDuration : null;
    });
    assert.equal(rightDockTransition, '0s', `右侧边栏停靠过渡未关闭：${rightDockTransition}`);

    return {
      desktopWide: reopenedWide,
      rightDock: rightDockTransition,
      drawerMask: drawerResult.maskDuration,
      drawerCol: drawerResult.colDuration,
    };
  });

  await check('C5 悬停文件出现 @ 伪元素并插入引用', async () => {
    await openFilesPanel(page);
    const fileRow = page
      .locator('li[data-files-entry="file"][data-files-path$="README.md"]')
      .first();
    await fileRow.waitFor({ state: 'attached' });
    const idle = await mentionGeometry(fileRow);
    assert.equal(idle.geometry.content, 'none', `未悬停时出现 @ 伪元素：${idle.geometry.content}`);
    assert.equal(idle.geometry.width, 0, `未悬停时 @ 伪元素有宽度：${idle.geometry.width}`);
    const beforeBox = await idle.action.boundingBox();
    const beforeRowBox = await idle.rowDiv.boundingBox();
    await idle.rowDiv.hover();
    await page.waitForTimeout(200);
    const hovered = await mentionGeometry(fileRow);
    assert.equal(
      hovered.geometry.content,
      '"@"',
      `悬停后没有 @ 伪元素：${hovered.geometry.content}`,
    );
    assert(
      hovered.geometry.width >= 18 && hovered.geometry.height >= 18,
      `@ 伪元素尺寸异常：${hovered.geometry.width}x${hovered.geometry.height}`,
    );
    const afterBox = await idle.action.boundingBox();
    assert(
      beforeBox && afterBox && Math.abs(beforeBox.x - afterBox.x) < 0.5,
      '悬停显示 @ 改变了文件行名称布局',
    );
    assert(
      beforeRowBox && hovered.geometry.x < beforeRowBox.x + beforeRowBox.width - 40,
      '@ 伪元素位于文件行最右侧',
    );
    const gapToName = hovered.geometry.x - hovered.geometry.width / 2 - hovered.geometry.labelRight;
    assert(gapToName >= 1 && gapToName <= 12, `@ 伪元素未紧跟名称右侧：间距 ${gapToName}px`);
    const successColor = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--dsw-alias-state-success-primary)';
      document.body.appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    const [r = 0, g = 0, b = 0] = successColor.match(/\d+/g)?.map(Number) ?? [];
    assert(
      (successColor.match(/\d+/g)?.length ?? 0) >= 3 && g > r && g > b,
      `宿主成功色不是绿色：${successColor}`,
    );
    assert.notEqual(hovered.geometry.color, successColor, '仅悬停文件行时 @ 提前变绿');

    const focusedHover = await hoverMention(fileRow);
    assert.equal(focusedHover.hoverAttr, 'true', '指针进入 @ 热区后未标记悬停状态');
    assert.equal(
      focusedHover.color,
      successColor,
      `@ 热区悬停未使用宿主成功色：${focusedHover.color} != ${successColor}`,
    );

    await clearComposer(page);
    await clickComposer(page);
    await page.keyboard.type('keep me please');
    await page.keyboard.press('Control+A');
    await clickMention(fileRow);
    let snapshot = await composerSnapshot(page);
    assert(snapshot.text.includes('keep me please'), `点击 @ 替换了选区：${snapshot.text}`);
    assert.equal(snapshot.chips.length, 1, `首次点击引用数量为 ${snapshot.chips.length}`);
    assert.equal(snapshot.chips[0], 'README.md', `文件引用标签为 ${snapshot.chips[0]}`);
    await clickMention(fileRow);
    snapshot = await composerSnapshot(page);
    assert(snapshot.text.includes('keep me please'), `连续点击替换了选区：${snapshot.text}`);
    assert.equal(snapshot.chips.length, 2, `连续点击引用数量为 ${snapshot.chips.length}`);
    assert.deepEqual(snapshot.chips, ['README.md', 'README.md'], '连续点击未按顺序追加引用');
    const focused = await page.evaluate(
      () => document.activeElement?.hasAttribute('data-composer-input') === true,
    );
    assert.equal(focused, true, '点击 @ 后输入框未重新聚焦');
    assert.equal(await activeRightTab(page), '文件', '点击 @ 打开了文件或切换了标签');
    await page.screenshot({ path: join(shots, 'c5-hover-file.png'), fullPage: true });
    return {
      idle: idle.geometry.content,
      hovered: hovered.geometry.content,
      size: [hovered.geometry.width, hovered.geometry.height],
      gapToName,
      color: [hovered.geometry.color, focusedHover.color],
      chips: snapshot.chips,
    };
  });

  await check('C6 文件夹 @ 引用不改变展开状态', async () => {
    await clearComposer(page);
    const cleared = await composerSnapshot(page);
    assert.equal(cleared.chips.length, 0, '清空后草稿仍有引用芯片');
    const folderRow = page
      .locator('li[data-files-entry="directory"][data-files-path$="src"]')
      .first();
    await folderRow.waitFor({ state: 'attached' });
    const trigger = folderRow.locator(':scope > div > button').first();
    const beforeCount = await page.locator('li[data-files-entry][data-files-path]').count();
    const beforeExpanded = await trigger.getAttribute('aria-expanded');
    const hovered = await hoverMention(folderRow);
    assert.equal(
      hovered.geometry.content,
      '"@"',
      `悬停文件夹行没有 @ 伪元素：${hovered.geometry.content}`,
    );
    await page.mouse.click(hovered.geometry.x, hovered.geometry.y);
    await page.waitForTimeout(450);
    const snapshot = await composerSnapshot(page);
    assert.equal(snapshot.chips.length, 1, `文件夹点击引用数量为 ${snapshot.chips.length}`);
    assert.equal(snapshot.chips[0], 'src/', `文件夹引用标签为 ${snapshot.chips[0]}`);
    assert.equal(
      await page.locator('li[data-files-entry][data-files-path]').count(),
      beforeCount,
      '点击文件夹 @ 改变了文件树展开状态',
    );
    assert.equal(
      await trigger.getAttribute('aria-expanded'),
      beforeExpanded,
      '点击文件夹 @ 改变了 aria-expanded',
    );
    await trigger.click();
    await page.waitForTimeout(500);
    const expandedAfter = await trigger.getAttribute('aria-expanded');
    assert.notEqual(expandedAfter, beforeExpanded, '文件夹主按钮无法展开');
    await trigger.click();
    await page.waitForTimeout(400);
    assert.equal(
      await trigger.getAttribute('aria-expanded'),
      beforeExpanded,
      '文件夹主按钮无法收起',
    );
    await page.screenshot({ path: join(shots, 'c6-hover-folder.png'), fullPage: true });
    return { chip: snapshot.chips[0], beforeExpanded, expandedAfter };
  });

  await check('C7 原生右键添加到对话保留光标与选区', async () => {
    await clearComposer(page);
    await clickComposer(page);
    await page.keyboard.type('keep me please');
    await page.keyboard.press('Control+A');
    const fileRow = page
      .locator('li[data-files-entry="file"][data-files-path$="README.md"]')
      .first();
    await fileRow.locator(':scope > div > button').first().click({ button: 'right' });
    await page.waitForTimeout(450);
    const menu = page.locator('[role="menu"]').last();
    await menu.waitFor({ state: 'visible' });
    const labels = (await menu.getByRole('menuitem').allInnerTexts()).map((text) => text.trim());
    assert(
      labels.includes('在侧边栏打开') && labels.includes('复制文件路径'),
      `右键菜单缺少原生项：${JSON.stringify(labels)}`,
    );
    assert.equal(
      labels.filter((label) => label === '添加到对话').length,
      1,
      `右键菜单「添加到对话」重复或缺失：${JSON.stringify(labels)}`,
    );
    await menu.getByRole('menuitem', { name: '添加到对话', exact: true }).click();
    await page.waitForTimeout(450);
    const snapshot = await composerSnapshot(page);
    assert(snapshot.text.includes('keep me please'), `原生右键替换了选区：${snapshot.text}`);
    assert.equal(snapshot.chips.length, 1, `原生右键引用数量为 ${snapshot.chips.length}`);
    assert.equal(snapshot.chips[0], 'README.md', `原生右键引用标签为 ${snapshot.chips[0]}`);
    const focused = await page.evaluate(
      () => document.activeElement?.hasAttribute('data-composer-input') === true,
    );
    assert.equal(focused, true, '原生右键添加后输入框未聚焦');
    assert.equal(await activeRightTab(page), '文件', '原生右键添加后打开了文件');
    await page.screenshot({ path: join(shots, 'c7-native-menu.png'), fullPage: true });
    return { items: labels.length, chips: snapshot.chips };
  });

  await check('C8 搜索树与预览旁文件树支持悬停 @', async () => {
    await clearComposer(page);
    const searchToggle = page.locator('[data-files-search-toggle]');
    await searchToggle.click();
    const searchInput = page.locator('[data-files-search]');
    await searchInput.waitFor({ state: 'visible' });
    await searchInput.fill('README');
    await page.waitForTimeout(900);
    const resultRow = page
      .locator('li[data-files-entry="file"][data-files-path$="README.md"]')
      .first();
    await resultRow.waitFor({ state: 'attached' });
    const resultHover = await hoverMention(resultRow);
    assert.equal(resultHover.geometry.content, '"@"', '搜索结果行悬停未显示 @ 伪元素');
    await page.mouse.click(resultHover.geometry.x, resultHover.geometry.y);
    await page.waitForTimeout(450);
    let snapshot = await composerSnapshot(page);
    assert.equal(snapshot.chips.length, 1, `搜索树点击引用数量为 ${snapshot.chips.length}`);
    assert.equal(snapshot.chips[0], 'README.md', `搜索树引用标签为 ${snapshot.chips[0]}`);

    await searchInput.fill('');
    await searchToggle.click();
    await page.waitForTimeout(700);
    await page
      .locator('li[data-files-entry="file"][data-files-path$="README.md"] > div > button')
      .first()
      .click();
    await page.waitForTimeout(1000);
    const navToggle = page.locator('[data-files-navigator-toggle]');
    await navToggle.click();
    await page.waitForTimeout(700);
    const navigator = page.locator('[data-files-navigator]');
    await navigator.waitFor({ state: 'visible' });
    const navRow = navigator
      .locator('li[data-files-entry="file"][data-files-path$="README.md"]')
      .first();
    await navRow.waitFor({ state: 'attached' });
    const navHover = await hoverMention(navRow);
    assert.equal(navHover.geometry.content, '"@"', '预览旁文件树悬停未显示 @ 伪元素');
    await page.mouse.click(navHover.geometry.x, navHover.geometry.y);
    await page.waitForTimeout(450);
    snapshot = await composerSnapshot(page);
    assert.equal(snapshot.chips.length, 2, `预览旁文件树引用数量为 ${snapshot.chips.length}`);
    assert.deepEqual(snapshot.chips, ['README.md', 'README.md'], '预览旁文件树引用顺序不符');
    assert.equal(await activeRightTab(page), 'README.md', '点击预览旁 @ 改变了当前标签');
    await page.screenshot({ path: join(shots, 'c8-search-preview.png'), fullPage: true });
    return { chips: snapshot.chips, tab: await activeRightTab(page) };
  });

  await check('E1 真实会话、探针快照与工具写入压力', async () => {
    // 重新加载页面，关闭前序用例打开的文件栏与搜索态，回到新会话界面。
    const reloaded = await page.goto(url, { waitUntil: 'domcontentloaded' });
    if (reloaded?.status() !== 200)
      throw new Error(`重新打开 GUI 失败：HTTP ${reloaded?.status()}`);
    await page.waitForTimeout(2500);
    await dismissWelcome(page);
    const reset = await probeRequest({ action: 'reset' });
    assert.equal(reset.status, 200, `重置探针返回 HTTP ${reset.status}`);
    assert.equal(reset.body?.ok, true, `重置探针失败：${reset.text.slice(0, 200)}`);
    await selectWorkspaceDraft();
    await sendMockPrompt('prepare session');
    await selectWorkspaceDraft();
    await sendMockPrompt('probe stress session');
    const afterTurn = await waitForProbe(
      (probe) =>
        (probe.features?.slimShadowsRegistered ?? 0) > 0 &&
        (probe.features?.jobShadowsRegistered ?? 0) > 0,
      15000,
    );
    assert.equal(afterTurn.activeListeners, 4, `活跃监听数为 ${afterTurn.activeListeners}`);
    assert.equal(afterTurn.errors, 0, `探针错误数 ${afterTurn.errors}`);
    assert(afterTurn.features.slimShadowsRegistered > 0, '精简工具 Schema 未注册影子');
    assert(afterTurn.features.jobShadowsRegistered > 0, '后台任务等待规范未注册影子');

    const resetAgain = await probeRequest({ action: 'reset' });
    assert.equal(resetAgain.body?.ok, true, '第二次重置探针失败');
    const stress = await probeRequest({ action: 'stress', iterations: 100 });
    assert.equal(stress.status, 200, `压力动作返回 HTTP ${stress.status}`);
    const body = stress.body ?? {};
    assert.equal(body.ok, true, `压力动作失败：${stress.text.slice(0, 200)}`);
    assert.equal(body.iterations, 100, '压力动作迭代次数不符');
    assert(body.agents >= 1, `压力动作活跃 Agent 数为 ${body.agents}`);
    assert.equal(body.registered, 100 * body.agents, '临时工具注册次数不符');
    assert(body.durationMs < 1000, `压力动作耗时 ${body.durationMs}ms`);
    const probe = body.probe ?? {};
    assert.equal(probe.activeListeners, 4, `压力后活跃监听数为 ${probe.activeListeners}`);
    assert.equal(probe.batchesScheduled, 1, `批次安排数 ${probe.batchesScheduled}`);
    assert.equal(probe.batchesFlushed, 1, `批次刷新数 ${probe.batchesFlushed}`);
    assert.equal(probe.listenerRuns, 4, `监听调用数 ${probe.listenerRuns}`);
    assert.equal(probe.maxListenersPerBatch, 4, `单批最大监听数 ${probe.maxListenersPerBatch}`);
    assert.deepEqual(probe.syncs, {
      slimToolSchema: 1,
      jobBackgroundWait: 1,
      bashInsteadOfPwsh: 1,
      betterSearch: 1,
    });
    assert(probe.toolsChangeEvents >= 200, `事件计数 ${probe.toolsChangeEvents} 小于 200`);
    assert(probe.suppressedEvents > 0, '压力批次未记录屏蔽事件');
    assert.equal(probe.errors, 0, `压力批次错误数 ${probe.errors}`);
    assert(probe.flushDurationMaxMs < 250, `刷新耗时 ${probe.flushDurationMaxMs}ms`);
    assert(probe.syncDurationMaxMs < 200, `同步耗时 ${probe.syncDurationMaxMs}ms`);
    assert((probe.features?.slimShadowsReused ?? 0) > 0, '压力批次未复用精简工具影子');
    assert((probe.features?.jobShadowsReused ?? 0) > 0, '压力批次未复用后台任务影子');
    assert((probe.features?.searchShadowsReused ?? 0) > 0, '压力批次未复用搜索工具影子');
    assert.equal(
      probe.features?.searchShadowsRegistered ?? 0,
      0,
      '无关压力批次不应重建搜索工具影子',
    );
    assert.equal(probe.features?.slimShadowsRegistered ?? 0, 0, '无关压力批次不应重建精简工具影子');
    assert.equal(probe.features?.jobShadowsRegistered ?? 0, 0, '无关压力批次不应重建后台任务影子');
    await page.screenshot({ path: join(shots, 'e1-probe-stress.png'), fullPage: true });
    return {
      agents: body.agents,
      events: probe.toolsChangeEvents,
      suppressed: probe.suppressedEvents,
      flushMaxMs: probe.flushDurationMaxMs,
      syncMaxMs: probe.syncDurationMaxMs,
      features: probe.features,
    };
  });

  await check('E2 完全权限挂载并释放 Git Bash 替换', async () => {
    const baseline = await readProbe();
    const beforeMounts = baseline.features?.bashMounts ?? 0;
    const beforeDecorations = baseline.features?.bashDecorations ?? 0;
    const beforeUnmounts = baseline.features?.bashUnmounts ?? 0;
    const permission = page.getByRole('button', { name: /访问模式，当前：/ });
    await permission.first().click();
    await page.waitForTimeout(300);
    await page.getByRole('menuitem', { name: '完全权限', exact: true }).click();
    const dialog = page.locator('[role="dialog"]').last();
    await dialog.waitFor({ state: 'visible', timeout: 10000 });
    await dialog.getByText('我已了解风险，并愿意继续', { exact: true }).click();
    await dialog.getByRole('button', { name: '启用完全权限', exact: true }).click();

    const immediateTools = await (async () => {
      await sendMockPrompt('full access immediate tool list');
      return waitForRequestTools(
        (names) => names.includes('read') && !names.includes('pwsh'),
        15000,
      );
    })();
    const mounted = await waitForProbe(
      (probe) =>
        (probe.features?.bashMounts ?? 0) > beforeMounts &&
        (probe.features?.bashDecorations ?? 0) > beforeDecorations,
      15000,
    );
    assert.equal(
      await page
        .getByRole('button', { name: /访问模式，当前：/ })
        .first()
        .getAttribute('aria-label'),
      '访问模式，当前：完全权限',
      '权限未切换到完全权限',
    );
    assert(!immediateTools.includes('pwsh'), '切到完全权限后的首次请求仍包含 pwsh');

    await sendMockPrompt('full access settled tool list');
    const fullTools = await waitForRequestTools(
      (names) => names.includes('bash') && !names.includes('pwsh'),
      15000,
    );
    const fullToolDefs = latestRequestTools();
    const fullBash = fullToolDefs.find((t) => t.name === 'bash');
    const fullChangeWorkdir = fullToolDefs.find((t) => t.name === 'change_workdir');
    assert(fullChangeWorkdir, '完全权限请求工具列表缺少 change_workdir');
    assert.equal(fullBash?.parameters?.properties?.workdir, undefined, 'bash Schema 仍含 workdir');
    assert.equal(
      fullBash?.parameters?.properties?.description,
      undefined,
      'bash Schema 仍含 description',
    );
    assert(
      !(fullBash?.parameters?.required ?? []).includes('description'),
      'bash required 仍含 description',
    );
    assert(
      !String(fullBash?.description ?? '').includes('pass `workdir`'),
      'bash 描述仍含 pass workdir 引导',
    );
    assert(
      !String(fullBash?.description ?? '').includes('Provide `description` before `command`'),
      'bash 描述仍含 description 顺序引导',
    );
    await page.screenshot({ path: join(shots, 'e2-full-access.png'), fullPage: true });

    await page
      .getByRole('button', { name: /访问模式，当前：/ })
      .first()
      .click();
    await page.waitForTimeout(300);
    await page.getByRole('menuitem', { name: '工作区内修改', exact: true }).click();
    await sendMockPrompt('workspace write tool list');
    const restrictedTools = await waitForRequestTools(
      (names) => names.includes('pwsh') && !names.includes('bash'),
      15000,
    );
    const restrictedToolDefs = latestRequestTools();
    const restrictedPwsh = restrictedToolDefs.find((t) => t.name === 'pwsh');
    const restrictedChangeWorkdir = restrictedToolDefs.find((t) => t.name === 'change_workdir');
    assert(restrictedChangeWorkdir, '工作区内修改请求工具列表缺少 change_workdir');
    assert.equal(
      restrictedPwsh?.parameters?.properties?.workdir,
      undefined,
      'pwsh Schema 仍含 workdir',
    );
    assert.equal(
      restrictedPwsh?.parameters?.properties?.description,
      undefined,
      'pwsh Schema 仍含 description',
    );
    assert(
      !(restrictedPwsh?.parameters?.required ?? []).includes('description'),
      'pwsh required 仍含 description',
    );
    assert(
      !String(restrictedPwsh?.description ?? '').includes('pass `workdir`'),
      'pwsh 描述仍含 pass workdir 引导',
    );
    assert(
      !String(restrictedPwsh?.description ?? '').includes('Provide `description` before `command`'),
      'pwsh 描述仍含 description 顺序引导',
    );
    const released = await waitForProbe(
      (probe) => (probe.features?.bashUnmounts ?? 0) > beforeUnmounts,
      15000,
    );
    assert.equal(
      await page
        .getByRole('button', { name: /访问模式，当前：/ })
        .first()
        .getAttribute('aria-label'),
      '访问模式，当前：工作区内修改',
      '权限未切回工作区内修改',
    );
    await page.screenshot({ path: join(shots, 'e2-workspace-write.png'), fullPage: true });
    return {
      mounts: mounted.features.bashMounts,
      decorations: mounted.features.bashDecorations,
      unmounts: released.features.bashUnmounts,
      immediateShells: immediateTools.filter((name) => name === 'pwsh' || name === 'bash'),
      fullShells: fullTools.filter((name) => name === 'pwsh' || name === 'bash'),
      restrictedShells: restrictedTools.filter((name) => name === 'pwsh' || name === 'bash'),
    };
  });

  await check('E3 配置面板渲染并实时开关能力', async () => {
    await page.getByRole('button', { name: '插件', exact: true }).click();
    const bundle = page.getByRole('button', { name: 'DSH 实用工具组合包', exact: true }).first();
    await bundle.waitFor({ state: 'visible', timeout: 20000 });
    await bundle.click();
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: '配置 Agent 优化' }).click();
    const panel = page.locator('[data-agent-optimization-config="true"]');
    await panel.waitFor({ state: 'visible', timeout: 20000 });
    const switches = page.locator('[data-agent-optimization-config="true"] [role="switch"]');
    assert.equal(await switches.count(), 6, '配置面板开关数量不是 6');
    const expectedLabels = [
      '更好的 grep & glob',
      '工作区目录切换工具',
      '后台任务等待规范',
      '允许Shell并行',
      '精简工具 Schema',
      'pwsh 替换为 bash',
    ];
    const actualLabels: string[] = [];
    for (let index = 0; index < expectedLabels.length; index += 1) {
      const control = switches.nth(index);
      actualLabels.push((await control.getAttribute('aria-label')) ?? '');
      assert.equal(
        await control.getAttribute('aria-checked'),
        'true',
        `第 ${index + 1} 个开关默认未开启`,
      );
    }
    assert.deepEqual(actualLabels, expectedLabels, '配置面板开关顺序不符');
    assert.equal(
      await panel
        .getByText('启用时，bash和pwsh工具会被设置为并行安全', { exact: true })
        .isVisible(),
      true,
      '缺少「允许Shell并行」说明文案',
    );
    const controls = page.locator(
      '[data-agent-optimization-config="true"] [role="switch"], [data-agent-optimization-config="true"] input',
    );
    assert.equal(await controls.count(), 7, '配置面板控件总数不是 7');
    assert.equal(
      await controls.nth(6).evaluate((el) => el.tagName.toLowerCase()),
      'input',
      'Git Bash 路径输入框未位于开关列表之后',
    );
    assert.equal(
      await page.locator('[data-agent-optimization-config="true"] input').count(),
      1,
      '配置面板缺少 Git Bash 路径输入框',
    );
    const before = await readProbe();
    const baselineReleased = before.features?.slimShadowsReleased ?? 0;
    const baselineRegistered = before.features?.slimShadowsRegistered ?? 0;
    const configPath = join(root, 'cordis.patch.yml');
    // 1. 仅关闭精简工具 Schema：parallelShell 仍开启，活跃监听保持不变但影子释放计数增长
    await page.getByRole('switch', { name: '精简工具 Schema' }).click();
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await panel
      .getByText('已保存并生效。', { exact: true })
      .waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(
      await page.getByRole('switch', { name: '精简工具 Schema' }).getAttribute('aria-checked'),
      'false',
      '关闭后精简工具 Schema 开关仍为开启',
    );
    const slimOnlyOff = await waitForProbe(
      (probe) =>
        probe.activeListeners === before.activeListeners &&
        (probe.features?.slimShadowsReleased ?? 0) > baselineReleased,
      15000,
    );
    if (existsSync(configPath)) {
      assert.match(
        readFileSync(configPath, 'utf8'),
        /slimToolSchema:\s*false/,
        '关闭配置未持久化到 profile 补丁',
      );
    }

    // 2. 继续关闭允许Shell并行（双关）：统一影子子插件卸载，活跃监听减 1
    await page.getByRole('switch', { name: '允许Shell并行' }).click();
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await panel
      .getByText('已保存并生效。', { exact: true })
      .waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(
      await page.getByRole('switch', { name: '允许Shell并行' }).getAttribute('aria-checked'),
      'false',
      '关闭后允许Shell并行开关仍为开启',
    );
    const off = await waitForProbe(
      (probe) =>
        probe.activeListeners === before.activeListeners - 1 &&
        (probe.features?.slimShadowsReleased ?? 0) >
          (slimOnlyOff.features?.slimShadowsReleased ?? 0),
      15000,
    );
    if (existsSync(configPath)) {
      assert.match(
        readFileSync(configPath, 'utf8'),
        /parallelShell:\s*false/,
        '关闭 parallelShell 配置未持久化到 profile 补丁',
      );
    }
    await page.screenshot({ path: join(shots, 'e3-config-off.png'), fullPage: true });

    // 3. 重新开启精简工具 Schema 与允许Shell并行并保存
    await page.getByRole('switch', { name: '精简工具 Schema' }).click();
    await page.getByRole('switch', { name: '允许Shell并行' }).click();
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await panel
      .getByText('已保存并生效。', { exact: true })
      .waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(
      await page.getByRole('switch', { name: '精简工具 Schema' }).getAttribute('aria-checked'),
      'true',
      '重新开启后精简工具 Schema 开关仍为关闭',
    );
    assert.equal(
      await page.getByRole('switch', { name: '允许Shell并行' }).getAttribute('aria-checked'),
      'true',
      '重新开启后允许Shell并行开关仍为关闭',
    );
    const restored = await waitForProbe(
      (probe) =>
        probe.activeListeners === before.activeListeners &&
        (probe.features?.slimShadowsRegistered ?? 0) > baselineRegistered,
      15000,
    );
    if (existsSync(configPath)) {
      const content = readFileSync(configPath, 'utf8');
      assert.doesNotMatch(content, /slimToolSchema:\s*false/, '重新开启后 profile 仍保留关闭值');
      assert.doesNotMatch(content, /parallelShell:\s*false/, '重新开启后 profile 仍保留关闭值');
    }
    await page.screenshot({ path: join(shots, 'e3-config-on.png'), fullPage: true });
    return {
      listenersSlimOff: slimOnlyOff.activeListeners,
      listenersBothOff: off.activeListeners,
      listenersRestored: restored.activeListeners,
      released: restored.features.slimShadowsReleased,
      registered: restored.features.slimShadowsRegistered,
    };
  });

  await check('E4 体验优化配置页展示九项开关并即时切换过渡动画', async () => {
    const back = page.getByRole('button', { name: 'DSH 实用工具组合包' }).first();
    if (await back.isVisible().catch(() => false)) {
      await back.click();
    } else {
      await page.getByRole('button', { name: '插件', exact: true }).click();
      const bundle = page.getByRole('button', { name: 'DSH 实用工具组合包', exact: true }).first();
      await bundle.waitFor({ state: 'visible', timeout: 20000 });
      await bundle.click();
    }
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: '配置 体验优化' }).click();
    const panel = page.locator('[data-experience-optimization-config="true"]');
    await panel.waitFor({ state: 'visible', timeout: 20000 });
    const switches = panel.locator('[role="switch"]');
    assert.equal(await switches.count(), 9, '体验优化配置面板开关数量不是 9');
    for (const label of [
      '右栏能力增强',
      '更宽的右栏',
      'Shell 保持连接',
      '禁止过渡动画',
      '加载项目 Claude 技能',
      '推理报错自动重试',
      '非正常结束 Turn 允许 Fork',
      '经典 Markdown 样式',
      '快捷继续会话',
    ]) {
      const control = page.getByRole('switch', { name: label });
      assert.equal(await control.count(), 1, `缺少开关 ${label}`);
      assert.equal(await control.getAttribute('aria-checked'), 'true', `开关 ${label} 默认未开启`);
    }
    assert.equal(
      await panel
        .getByText('有消息的会话空闲且输入为空时，将禁用的发送按钮变为继续按钮。', { exact: true })
        .count(),
      1,
      '快捷继续会话说明文案未简化',
    );
    await page.screenshot({
      path: join(shots, 'experience-optimization-config.png'),
      fullPage: true,
    });

    await page.getByRole('switch', { name: '禁止过渡动画' }).click();
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await panel
      .getByText('已保存并生效。', { exact: true })
      .waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForFunction(
      () => document.getElementById('dsh-perf-optimization-style') === null,
      undefined,
      { timeout: 15000 },
    );
    const statusOff = await api('/api/dsh-practical-tools/status');
    assert.equal(statusOff.body?.rows?.disableTransitions, false, '状态路由未反映禁止过渡动画关闭');
    assert.equal(
      statusOff.body?.rows?.keepTerminalMounted,
      true,
      '关闭过渡动画影响了 Shell 保持连接',
    );
    assert.equal(statusOff.body?.rows?.sidebarFileTools, true, '关闭过渡动画影响了右栏能力增强');
    const afterOff = await page.evaluate(() => {
      const wideEl = document.querySelector(
        'div:has(> [data-rightbar-col]) > div:has([data-sidebar-toggle]) [class*="wide"]',
      );
      return {
        stylePresent: document.getElementById('dsh-perf-optimization-style') !== null,
        wideAnimation: wideEl ? getComputedStyle(wideEl).animationName : null,
      };
    });
    assert.equal(afterOff.stylePresent, false, '停用后性能样式表未卸载');
    assert.notEqual(afterOff.wideAnimation, 'none', '停用后左侧边栏渐显动画未恢复');

    await page.getByRole('switch', { name: '禁止过渡动画' }).click();
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await panel
      .getByText('已保存并生效。', { exact: true })
      .waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForFunction(
      () => document.getElementById('dsh-perf-optimization-style') !== null,
      undefined,
      { timeout: 15000 },
    );
    const afterOn = await page.evaluate(() => {
      const wideEl = document.querySelector(
        'div:has(> [data-rightbar-col]) > div:has([data-sidebar-toggle]) [class*="wide"]',
      );
      return wideEl ? getComputedStyle(wideEl).animationName : null;
    });
    assert.equal(afterOn, 'none', '重新开启后左侧边栏渐显未再次关闭');
    return { restoredAnimation: afterOff.wideAnimation, reenabledAnimation: afterOn };
  });

  await check('E6 小工具配置页展示两项按钮开关并即时启停重启按钮', async () => {
    const back = page.getByRole('button', { name: 'DSH 实用工具组合包' }).first();
    await back.click();
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: '配置 小工具' }).click();
    const panel = page.locator('[data-widgets-config="true"]');
    await panel.waitFor({ state: 'visible', timeout: 20000 });
    const switches = panel.locator('[role="switch"]');
    assert.equal(await switches.count(), 2, '小工具配置面板开关数量不是 2');
    for (const label of ['重启按钮', '清理会话按钮']) {
      const control = page.getByRole('switch', { name: label });
      assert.equal(await control.count(), 1, `缺少开关 ${label}`);
      assert.equal(await control.getAttribute('aria-checked'), 'true', `开关 ${label} 默认未开启`);
    }
    await page.screenshot({ path: join(shots, 'widgets-config.png'), fullPage: true });

    await page.getByRole('switch', { name: '重启按钮' }).click();
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await panel
      .getByText('已保存并生效。', { exact: true })
      .waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForFunction(
      () => document.querySelector('button[aria-label="重启 DSH"]') === null,
      undefined,
      { timeout: 15000 },
    );
    const statusOff = await api('/api/dsh-practical-tools/status');
    assert.equal(
      statusOff.body?.rows?.restart,
      false,
      '关闭重启按钮后状态路由应报告 restart=false',
    );
    assert.equal(statusOff.body?.rows?.sweeper, true, '关闭重启按钮不应影响 sweeper 状态');
    assert.equal(
      await page.locator('button[aria-label="清理会话"]').count(),
      1,
      '关闭重启按钮不应影响清理会话按钮',
    );

    const sidebarToggle = page.locator('button[data-sidebar-toggle]').first();
    await sidebarToggle.click();
    await page.waitForFunction(
      () => document.querySelector('[data-sidebar-collapsed]') !== null,
      undefined,
      { timeout: 10000 },
    );
    await page.waitForTimeout(300);
    const sweepRail = await page.evaluate(() => {
      const entry = document.querySelector('.dsptr-sweeper-entry[data-rail="rail"]');
      const btn = entry?.querySelector('button');
      const sidebarEl =
        entry?.closest('[data-slot="sidebar"]')?.firstElementChild ??
        entry?.closest('[class*="footArea"]');
      const actions = entry?.closest('[class*="footerActions"]');
      return {
        hasEntry: entry !== null,
        flexDirection: actions ? getComputedStyle(actions).flexDirection : null,
        btnLeft: btn ? Math.round(btn.getBoundingClientRect().left) : -1,
        btnRight: btn ? Math.round(btn.getBoundingClientRect().right) : -1,
        sidebarLeft: sidebarEl ? Math.round(sidebarEl.getBoundingClientRect().left) : -1,
        sidebarRight: sidebarEl ? Math.round(sidebarEl.getBoundingClientRect().right) : -1,
      };
    });
    assert.equal(sweepRail.hasEntry, true, '窄栏下清理会话入口缺少 data-rail 标记');
    assert.equal(
      sweepRail.flexDirection,
      'column',
      `仅剩清理会话按钮时窄栏未纵向排列：${sweepRail.flexDirection}`,
    );
    assert(
      sweepRail.btnLeft >= sweepRail.sidebarLeft - 1 &&
        sweepRail.btnRight <= sweepRail.sidebarRight + 1,
      `窄栏下清理会话按钮横向溢出：${JSON.stringify(sweepRail)}`,
    );
    await expectSidebarTooltip(sweepButton, 'right', () => sweepButton.hover());
    await page.mouse.move(0, 0);
    await sidebarToggle.click();
    await page.waitForTimeout(300);

    await page.getByRole('switch', { name: '重启按钮' }).click();
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await panel
      .getByText('已保存并生效。', { exact: true })
      .waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForFunction(
      () => document.querySelector('button[aria-label="重启 DSH"]') !== null,
      undefined,
      { timeout: 15000 },
    );
    const restartOn = await api('/api/dsh-practical-tools/restart/info');
    assert.equal(restartOn.status, 200, '恢复重启按钮后 /restart/info 应返回 200');
    return { restartOff: statusOff.body?.rows?.restart, onStatus: restartOn.status };
  });

  await check('E5 插件明细页按目标顺序展示五行且图标互不重复', async () => {
    const back = page.getByRole('button', { name: 'DSH 实用工具组合包' }).first();
    await back.click();
    await page.locator('[data-plugin-rows]').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(600);
    const expectedFeatureOrder = [
      'preset-lite',
      'agent-optimization',
      'experience-optimization',
      'widgets',
      'official-features',
    ];
    const allRows = await page.evaluate(() =>
      [...document.querySelectorAll('[data-plugin-row]')].map((row) => {
        const id = row.getAttribute('data-plugin-row') ?? '';
        const img = row.querySelector('img');
        return {
          id,
          suffix: id.split(':').at(-1) ?? id,
          src: img?.getAttribute('src') ?? null,
          complete: img?.complete ?? false,
          naturalWidth: img?.naturalWidth ?? 0,
          width: img?.getBoundingClientRect().width ?? 0,
        };
      }),
    );
    const rowData = allRows.filter((item) => item.suffix !== 'dsh-plugin-practical-tool-bundle');
    assert.deepEqual(
      rowData.map((item) => item.suffix),
      expectedFeatureOrder,
      `功能行顺序不符：${JSON.stringify(rowData.map((item) => item.suffix))}`,
    );
    for (const item of rowData) {
      assert(
        item.src !== null && item.complete && item.naturalWidth > 0,
        `${item.suffix} 图标未加载`,
      );
    }
    assert.equal(
      new Set(rowData.map((item) => item.src)).size,
      expectedFeatureOrder.length,
      '存在重复的功能行图标',
    );
    await page.locator('[data-plugin-rows]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(shots, 'plugin-rows-list.png'), fullPage: true });
    return { order: rowData.map((item) => item.suffix), count: rowData.length };
  });

  await check('E7 拓展 Turn Fork 解锁非正常结束 Turn 且开关可热还原', async () => {
    await selectWorkspaceDraft();
    const composer = page.locator('[data-composer-input]');
    const box = await composer.boundingBox();
    if (box === null) throw new Error('输入框不可见');
    await page.mouse.click(box.x + box.width - 12, box.y + box.height / 2);
    await page.keyboard.type('[RDT_FORCE_TURN_ERROR] trigger error turn');
    await page.getByRole('button', { name: '发送消息' }).click();
    await page
      .getByText('mock：第一段回复后出错', { exact: true })
      .last()
      .waitFor({ state: 'visible', timeout: 20000 });
    await page
      .locator('[data-chat-flow-kind="turn-error"]')
      .last()
      .waitFor({ state: 'visible', timeout: 20000 });
    const forkButton = page.locator('[data-turn-tail] button[aria-label="在新对话中分支"]').last();
    await forkButton.waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(
      await forkButton.getAttribute('data-unavailable'),
      null,
      '开启 extendTurnFork 时报错 Turn 的 Fork 按钮仍处于 data-unavailable',
    );
    assert.equal(
      await forkButton.getAttribute('aria-disabled'),
      null,
      '开启 extendTurnFork 时报错 Turn 的 Fork 按钮仍处于 aria-disabled',
    );
    assert.equal(
      await page
        .locator('[data-chat-flow-kind="user"] button[aria-label="在新对话中分支"]')
        .count(),
      0,
      '不应在用户消息行额外新增 Fork 按钮',
    );
    const errorRowKey = await page.evaluate(() => {
      const active = document.querySelector(
        '[data-row-key^="session:"][aria-current="true"], [data-row-key^="session:"][data-active="true"]',
      );
      const first = active ?? document.querySelector('[data-row-key^="session:"]');
      return first?.getAttribute('data-row-key') ?? null;
    });
    assert(errorRowKey !== null, '找不到当前报错会话的侧栏条目');

    // 在「体验优化」关闭开关，确认按钮即时恢复 DSH 原生禁用态。
    await page.getByRole('button', { name: '插件', exact: true }).click();
    const bundle = page.getByRole('button', { name: 'DSH 实用工具组合包', exact: true }).first();
    await bundle.waitFor({ state: 'visible', timeout: 20000 });
    await bundle.click();
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: '配置 体验优化' }).click();
    const panel = page.locator('[data-experience-optimization-config="true"]');
    await panel.waitFor({ state: 'visible', timeout: 20000 });
    await page.getByRole('switch', { name: '非正常结束 Turn 允许 Fork' }).click();
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await panel
      .getByText('已保存并生效。', { exact: true })
      .waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForFunction(
      async () => {
        const res = await fetch('/api/dsh-practical-tools/status', { credentials: 'same-origin' });
        const json = (await res.json()) as { rows?: { extendTurnFork?: unknown } };
        return json?.rows?.extendTurnFork === false;
      },
      undefined,
      { timeout: 15000 },
    );

    await page.locator(`[data-row-key="${errorRowKey}"]`).first().click();
    await forkButton.waitFor({ state: 'visible', timeout: 15000 });
    const offUnavailable = await forkButton.getAttribute('data-unavailable');
    const offAriaDisabled = await forkButton.getAttribute('aria-disabled');

    // 重新开启开关并验证 Fork 按钮可用且可实际分叉打开子会话。
    await page.getByRole('button', { name: '插件', exact: true }).click();
    await bundle.waitFor({ state: 'visible', timeout: 20000 });
    await bundle.click();
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: '配置 体验优化' }).click();
    await panel.waitFor({ state: 'visible', timeout: 20000 });
    await page.getByRole('switch', { name: '非正常结束 Turn 允许 Fork' }).click();
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await panel
      .getByText('已保存并生效。', { exact: true })
      .waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForFunction(
      async () => {
        const res = await fetch('/api/dsh-practical-tools/status', { credentials: 'same-origin' });
        const json = (await res.json()) as { rows?: { extendTurnFork?: unknown } };
        return json?.rows?.extendTurnFork === true;
      },
      undefined,
      { timeout: 15000 },
    );

    await page.locator(`[data-row-key="${errorRowKey}"]`).first().click();
    await page.waitForFunction(
      () => {
        const btn = document.querySelector('[data-turn-tail] button[aria-label="在新对话中分支"]');
        return btn !== null && btn.getAttribute('data-unavailable') === null;
      },
      undefined,
      { timeout: 15000 },
    );
    const sessionCountBefore = await page.locator('[data-row-key^="session:"]').count();
    const rowKeysBefore = await page
      .locator('[data-row-key^="session:"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-row-key') ?? ''));
    await forkButton.click();
    await page.waitForFunction(
      (beforeKeys) =>
        [...document.querySelectorAll('[data-row-key^="session:"]')].some(
          (el) => !beforeKeys.includes(el.getAttribute('data-row-key') ?? ''),
        ),
      rowKeysBefore,
      { timeout: 20000 },
    );
    await page
      .getByText('mock：第一段回复后出错', { exact: true })
      .last()
      .waitFor({ state: 'visible', timeout: 15000 });
    const sessionCountAfter = await page.locator('[data-row-key^="session:"]').count();
    await page.screenshot({ path: join(shots, 'e7-extend-turn-fork.png'), fullPage: true });
    return {
      offUnavailable,
      offAriaDisabled,
      sessionCountBefore,
      sessionCountAfter,
    };
  });

  await check('E13 经典 Markdown 样式覆盖全部排版元素并保留轨迹页紧凑排版', async () => {
    await selectWorkspaceDraft();
    await selectPreset('简洁模式');
    const composer = page.locator('[data-composer-input]');
    await composer.waitFor({ state: 'visible', timeout: 20000 });
    const box = await composer.boundingBox();
    if (box === null) throw new Error('输入框不可见');
    await page.mouse.click(box.x + box.width - 12, box.y + box.height / 2);
    await page.keyboard.type('[RDT_CLASSIC_MARKDOWN] render markdown sample');
    await page.getByRole('button', { name: '发送消息' }).click();
    await page
      .getByRole('heading', { name: 'Classic Heading One' })
      .last()
      .waitFor({ state: 'visible', timeout: 20000 });

    const sampleRowKey = await page.evaluate(() => {
      const active = document.querySelector(
        '[data-row-key^="session:"][aria-current="true"], [data-row-key^="session:"][data-active="true"]',
      );
      const first = active ?? document.querySelector('[data-row-key^="session:"]');
      return first?.getAttribute('data-row-key') ?? null;
    });
    assert(sampleRowKey !== null, '找不到经典 Markdown 样例会话条目');

    const readMarkdownMetrics = () =>
      page.evaluate(() => {
        const heading = [
          ...document.querySelectorAll(
            'div[class*="_markdown"]:where([class$="_markdown"], [class*="_markdown "]) h1',
          ),
        ].find((el) => el.textContent?.trim() === 'Classic Heading One');
        const rootEl = heading?.closest(
          'div[class*="_markdown"]:where([class$="_markdown"], [class*="_markdown "])',
        );
        if (!heading || !rootEl) return null;
        const h2 = [...rootEl.querySelectorAll('h2')].find(
          (el) => el.textContent?.trim() === 'Classic Heading Two',
        );
        const h3 = [...rootEl.querySelectorAll('h3')].find(
          (el) => el.textContent?.trim() === 'Classic Heading Three',
        );
        const strong = rootEl.querySelector('strong');
        const paragraphs = rootEl.querySelectorAll('p');
        const secondP = paragraphs[1] ?? null;
        const link = rootEl.querySelector('a');
        const code = rootEl.querySelector(':not(pre) > code');
        const blockquote = rootEl.querySelector('blockquote');
        const list = rootEl.querySelector('ul');
        const secondLi = list?.querySelectorAll('li')[1] ?? null;
        if (
          !h2 ||
          !h3 ||
          !strong ||
          !secondP ||
          !link ||
          !code ||
          !blockquote ||
          !list ||
          !secondLi
        ) {
          return null;
        }
        const rootStyle = getComputedStyle(rootEl);
        const h1Style = getComputedStyle(heading);
        const h2Style = getComputedStyle(h2);
        const h3Style = getComputedStyle(h3);
        const strongStyle = getComputedStyle(strong);
        const pStyle = getComputedStyle(secondP);
        const linkStyle = getComputedStyle(link);
        const codeStyle = getComputedStyle(code);
        const bqStyle = getComputedStyle(blockquote);
        const bqBefore = getComputedStyle(blockquote, '::before');
        const ulStyle = getComputedStyle(list);
        const liStyle = getComputedStyle(secondLi);
        return {
          stylePresent: document.getElementById('dsh-classic-markdown-style') !== null,
          textColor: rootStyle.color,
          h1Weight: h1Style.fontWeight,
          h1Size: h1Style.fontSize,
          h2Weight: h2Style.fontWeight,
          h2Size: h2Style.fontSize,
          h3Weight: h3Style.fontWeight,
          h3Size: h3Style.fontSize,
          strongWeight: strongStyle.fontWeight,
          pMarginTop: pStyle.marginTop,
          linkColor: linkStyle.color,
          linkDecoration: linkStyle.textDecorationLine,
          codeDisplay: codeStyle.display,
          codeBorderWidth: codeStyle.borderTopWidth,
          codeBg: codeStyle.backgroundColor,
          bqBorderLeft: bqStyle.borderLeftWidth,
          bqPaddingLeft: bqStyle.paddingLeft,
          bqBeforeContent: bqBefore.content,
          ulPaddingLeft: ulStyle.paddingLeft,
          liMarginTop: liStyle.marginTop,
        };
      });

    const onMetrics = await readMarkdownMetrics();
    assert(onMetrics !== null, '未能定位经典 Markdown 样例元素');
    assert.equal(onMetrics.stylePresent, true, '开启时缺少 #dsh-classic-markdown-style');
    assert.equal(onMetrics.h1Weight, '700', `开启时 h1 字重应为 700，实际 ${onMetrics.h1Weight}`);
    assert.equal(onMetrics.h1Size, '21px', `开启时 h1 字号应为 21px，实际 ${onMetrics.h1Size}`);
    assert.equal(onMetrics.h2Weight, '700', `开启时 h2 字重应为 700，实际 ${onMetrics.h2Weight}`);
    assert.equal(onMetrics.h2Size, '19px', `开启时 h2 字号应为 19px，实际 ${onMetrics.h2Size}`);
    assert.equal(onMetrics.h3Weight, '700', `开启时 h3 字重应为 700，实际 ${onMetrics.h3Weight}`);
    assert.equal(onMetrics.h3Size, '18px', `开启时 h3 字号应为 18px，实际 ${onMetrics.h3Size}`);
    assert.equal(
      onMetrics.strongWeight,
      '600',
      `开启时 strong 字重应为 600，实际 ${onMetrics.strongWeight}`,
    );
    assert.equal(
      onMetrics.pMarginTop,
      '16px',
      `开启时段落上边距应为 16px，实际 ${onMetrics.pMarginTop}`,
    );
    assert.notEqual(onMetrics.linkColor, onMetrics.textColor, '开启时链接未恢复蓝色');
    assert.equal(
      onMetrics.linkDecoration,
      'none',
      `开启时链接静止不应带下划线，实际 ${onMetrics.linkDecoration}`,
    );
    assert.equal(
      onMetrics.codeDisplay,
      'inline-flex',
      `开启时行内代码 display 应为 inline-flex，实际 ${onMetrics.codeDisplay}`,
    );
    assert.notEqual(onMetrics.codeBorderWidth, '0px', '开启时行内代码缺少边框');
    assert.equal(
      onMetrics.bqBorderLeft,
      '2px',
      `开启时引用块左边框应为 2px，实际 ${onMetrics.bqBorderLeft}`,
    );
    assert.equal(
      onMetrics.bqPaddingLeft,
      '14px',
      `开启时引用块左内边距应为 14px，实际 ${onMetrics.bqPaddingLeft}`,
    );
    assert.equal(
      onMetrics.bqBeforeContent,
      'none',
      `开启时引用块不应渲染伪元素竖条，实际 ${onMetrics.bqBeforeContent}`,
    );
    assert.equal(
      onMetrics.ulPaddingLeft,
      '18px',
      `开启时列表左内边距应为 18px，实际 ${onMetrics.ulPaddingLeft}`,
    );
    assert.equal(
      onMetrics.liMarginTop,
      '6px',
      `开启时列表项间距应为 6px，实际 ${onMetrics.liMarginTop}`,
    );
    await page.screenshot({ path: join(shots, 'e13-classic-markdown-on.png'), fullPage: true });

    const openConversationView = async (tabName: '轨迹' | '对话') => {
      const directTab = page
        .locator('[data-conversation-tabs] [role="tab"]')
        .filter({ hasText: tabName })
        .first();
      if ((await directTab.count()) > 0) {
        await directTab.click();
        return;
      }
      await page.getByRole('button', { name: '更多会话视图' }).click();
      await page.getByRole('menuitem', { name: tabName }).first().click();
    };

    // 验证轨迹页系统提示词（.markdownPayload）与记录预览（.markdownPreview）保持宿主紧凑排版
    await openConversationView('轨迹');
    const systemRow = page.locator('tr[data-kind="system"]').first();
    await systemRow.waitFor({ state: 'visible', timeout: 20000 });
    await systemRow.click();
    const systemPromptTab = page.locator('#trajectory-detail-system-prompt');
    await systemPromptTab.waitFor({ state: 'visible', timeout: 15000 });
    await systemPromptTab.click();
    await page
      .locator('#trajectory-detail-panel [class*="_markdownPayload"] h2')
      .first()
      .waitFor({ state: 'visible', timeout: 15000 });

    const trajectorySystemMetrics = await page.evaluate(() => {
      const panel = document.getElementById('trajectory-detail-panel');
      const payload = panel?.querySelector('[class*="_markdownPayload"]');
      const mdRoot = payload?.querySelector(':scope > div:not([data-markdown-variant="compact"])');
      const h2 = mdRoot?.querySelector('h2');
      if (!mdRoot || !h2) return null;
      const rootStyle = getComputedStyle(mdRoot);
      const h2Style = getComputedStyle(h2);
      return {
        stylePresent: document.getElementById('dsh-classic-markdown-style') !== null,
        bodySize: rootStyle.fontSize,
        h2Size: h2Style.fontSize,
        h2Weight: h2Style.fontWeight,
      };
    });
    assert(trajectorySystemMetrics !== null, '未能定位轨迹页系统提示词 Markdown 元素');
    assert.equal(trajectorySystemMetrics.stylePresent, true, '轨迹页缺少经典样式表');
    assert.equal(
      trajectorySystemMetrics.bodySize,
      '13px',
      `轨迹页系统提示词正文字号应为 13px，实际 ${trajectorySystemMetrics.bodySize}`,
    );
    assert.equal(
      trajectorySystemMetrics.h2Size,
      '15px',
      `轨迹页系统提示词 h2 字号应为 15px，实际 ${trajectorySystemMetrics.h2Size}`,
    );
    assert.equal(
      trajectorySystemMetrics.h2Weight,
      '600',
      `轨迹页系统提示词 h2 字重应为 600，实际 ${trajectorySystemMetrics.h2Weight}`,
    );
    await page.screenshot({
      path: join(shots, 'e13-trajectory-system-prompt-on.png'),
      fullPage: true,
    });

    const assistantRow = page.locator('tr[data-kind="message"]').last();
    await assistantRow.waitFor({ state: 'visible', timeout: 15000 });
    await assistantRow.click();
    const overviewTab = page.locator('#trajectory-detail-overview');
    await overviewTab.waitFor({ state: 'visible', timeout: 15000 });
    await overviewTab.click();
    await page
      .locator('#trajectory-detail-panel [class*="_markdownPreview"] h1')
      .first()
      .waitFor({ state: 'visible', timeout: 15000 });

    const trajectoryPreviewMetrics = await page.evaluate(() => {
      const panel = document.getElementById('trajectory-detail-panel');
      const preview = panel?.querySelector('[class*="_markdownPreview"]');
      const mdRoot = preview?.querySelector(':scope > div:not([data-markdown-variant="compact"])');
      const h1 = mdRoot?.querySelector('h1');
      const h2 = mdRoot?.querySelector('h2');
      const h3 = mdRoot?.querySelector('h3');
      const secondLi = mdRoot?.querySelectorAll('ul li')[1] ?? null;
      if (!mdRoot || !h1 || !h2 || !h3 || !secondLi) return null;
      const rootStyle = getComputedStyle(mdRoot);
      const h1Style = getComputedStyle(h1);
      const h2Style = getComputedStyle(h2);
      const h3Style = getComputedStyle(h3);
      const liStyle = getComputedStyle(secondLi);
      return {
        bodySize: rootStyle.fontSize,
        h1Size: h1Style.fontSize,
        h1Weight: h1Style.fontWeight,
        h2Size: h2Style.fontSize,
        h2Weight: h2Style.fontWeight,
        h3Size: h3Style.fontSize,
        h3Weight: h3Style.fontWeight,
        liMarginTop: liStyle.marginTop,
      };
    });
    assert(trajectoryPreviewMetrics !== null, '未能定位轨迹页记录预览 Markdown 元素');
    assert.equal(
      trajectoryPreviewMetrics.bodySize,
      '13px',
      `轨迹页记录预览正文字号应为 13px，实际 ${trajectoryPreviewMetrics.bodySize}`,
    );
    assert.equal(
      trajectoryPreviewMetrics.h1Size,
      '16px',
      `轨迹页记录预览 h1 字号应为 16px，实际 ${trajectoryPreviewMetrics.h1Size}`,
    );
    assert.equal(
      trajectoryPreviewMetrics.h1Weight,
      '600',
      `轨迹页记录预览 h1 字重应为 600，实际 ${trajectoryPreviewMetrics.h1Weight}`,
    );
    assert.equal(
      trajectoryPreviewMetrics.h2Size,
      '15px',
      `轨迹页记录预览 h2 字号应为 15px，实际 ${trajectoryPreviewMetrics.h2Size}`,
    );
    assert.equal(
      trajectoryPreviewMetrics.h2Weight,
      '600',
      `轨迹页记录预览 h2 字重应为 600，实际 ${trajectoryPreviewMetrics.h2Weight}`,
    );
    assert.equal(
      trajectoryPreviewMetrics.h3Size,
      '14px',
      `轨迹页记录预览 h3 字号应为 14px，实际 ${trajectoryPreviewMetrics.h3Size}`,
    );
    assert.equal(
      trajectoryPreviewMetrics.h3Weight,
      '600',
      `轨迹页记录预览 h3 字重应为 600，实际 ${trajectoryPreviewMetrics.h3Weight}`,
    );
    assert.equal(
      trajectoryPreviewMetrics.liMarginTop,
      '3px',
      `轨迹页记录预览列表项间距应为 3px，实际 ${trajectoryPreviewMetrics.liMarginTop}`,
    );
    await openConversationView('对话');

    const toggleClassicMarkdown = async (expectEnabled: boolean) => {
      await page.getByRole('button', { name: '插件', exact: true }).click();
      const bundle = page.getByRole('button', { name: 'DSH 实用工具组合包', exact: true }).first();
      await bundle.waitFor({ state: 'visible', timeout: 20000 });
      await bundle.click();
      await page.waitForTimeout(600);
      await page.getByRole('button', { name: '配置 体验优化' }).click();
      const panel = page.locator('[data-experience-optimization-config="true"]');
      await panel.waitFor({ state: 'visible', timeout: 20000 });
      await page.getByRole('switch', { name: '经典 Markdown 样式' }).click();
      await page.getByRole('button', { name: '保存', exact: true }).click();
      await panel
        .getByText('已保存并生效。', { exact: true })
        .waitFor({ state: 'visible', timeout: 10000 });
      await page.waitForFunction(
        (expected) => (document.getElementById('dsh-classic-markdown-style') !== null) === expected,
        expectEnabled,
        { timeout: 15000 },
      );
    };

    await toggleClassicMarkdown(false);
    const statusOff = await api('/api/dsh-practical-tools/status');
    assert.equal(statusOff.body?.rows?.classicMarkdown, false, '状态路由未反映经典 Markdown 关闭');
    assert.equal(
      statusOff.body?.rows?.disableTransitions,
      true,
      '关闭经典 Markdown 影响了同行开关',
    );

    await page.locator(`[data-row-key="${sampleRowKey}"]`).first().click();
    await page
      .getByRole('heading', { name: 'Classic Heading One' })
      .last()
      .waitFor({ state: 'visible', timeout: 15000 });
    const offMetrics = await readMarkdownMetrics();
    assert(offMetrics !== null, '关闭后未能定位样例元素');
    assert.equal(offMetrics.stylePresent, false, '关闭后样式表未移除');
    assert.equal(offMetrics.h1Weight, '500', `关闭后 h1 字重未还原，实际 ${offMetrics.h1Weight}`);
    assert.equal(offMetrics.h1Size, '20px', `关闭后 h1 字号未还原，实际 ${offMetrics.h1Size}`);
    assert.equal(offMetrics.h2Weight, '500', `关闭后 h2 字重未还原，实际 ${offMetrics.h2Weight}`);
    assert.equal(offMetrics.h2Size, '17px', `关闭后 h2 字号未还原，实际 ${offMetrics.h2Size}`);
    assert.equal(offMetrics.h3Weight, '500', `关闭后 h3 字重未还原，实际 ${offMetrics.h3Weight}`);
    assert.equal(offMetrics.h3Size, '16px', `关闭后 h3 字号未还原，实际 ${offMetrics.h3Size}`);
    assert.equal(
      offMetrics.strongWeight,
      '500',
      `关闭后 strong 字重未还原，实际 ${offMetrics.strongWeight}`,
    );
    assert.equal(
      offMetrics.pMarginTop,
      '12px',
      `关闭后段落间距未还原，实际 ${offMetrics.pMarginTop}`,
    );
    assert.equal(
      offMetrics.linkDecoration,
      'underline',
      `关闭后链接下划线未还原，实际 ${offMetrics.linkDecoration}`,
    );
    assert.equal(
      offMetrics.codeDisplay,
      'inline',
      `关闭后行内代码未还原，实际 ${offMetrics.codeDisplay}`,
    );
    assert.equal(
      offMetrics.bqBorderLeft,
      '0px',
      `关闭后引用块左边框未还原，实际 ${offMetrics.bqBorderLeft}`,
    );
    assert.equal(
      offMetrics.ulPaddingLeft,
      '24px',
      `关闭后列表缩进未还原，实际 ${offMetrics.ulPaddingLeft}`,
    );
    assert.notEqual(offMetrics.codeBg, onMetrics.codeBg, '关闭后行内代码背景色未还原');
    await page.screenshot({ path: join(shots, 'e13-classic-markdown-off.png'), fullPage: true });

    await toggleClassicMarkdown(true);
    return { onMetrics, trajectorySystemMetrics, trajectoryPreviewMetrics, offMetrics };
  });

  await check('E8 简洁模式配置面板、双开关热更新持久化与系统提示词结构验证', async () => {
    /** 读取 requests.jsonl 最后一条请求的工具名与系统提示词。 */
    const readLatestMockRequest = () => {
      const requestsPath = join(root, 'requests.jsonl');
      const lines = readFileSync(requestsPath, 'utf8')
        .split('\n')
        .filter((line) => line.trim() !== '');
      const latest = JSON.parse(lines.at(-1) ?? '{}') as {
        tools?: { name?: unknown }[];
        messages?: { role?: unknown; content?: unknown }[];
        system?: unknown;
      };
      const toolNames = (latest.tools ?? [])
        .map((tool) => tool?.name)
        .filter((name): name is string => typeof name === 'string');
      const systemFromMessages = (latest.messages ?? [])
        .filter((msg) => msg?.role === 'system')
        .flatMap((msg) =>
          typeof msg?.content === 'string'
            ? [msg.content]
            : Array.isArray(msg?.content)
              ? (msg.content as Array<string | { text?: string }>).map((block) =>
                  typeof block === 'string' ? block : (block?.text ?? ''),
                )
              : [],
        )
        .join('\n');
      const systemFromField =
        typeof latest.system === 'string'
          ? latest.system
          : Array.isArray(latest.system)
            ? (latest.system as Array<string | { text?: string }>)
                .map((item) => (typeof item === 'string' ? item : (item?.text ?? '')))
                .join('\n')
            : '';
      const system = [systemFromField, systemFromMessages].filter(Boolean).join('\n');
      return { toolNames, system };
    };

    /** 提取 `## Using your tools` 段落顶层 `- ` 条目。 */
    const usingToolsItemsOf = (system: string): string[] => {
      const start = system.indexOf('## Using your tools');
      assert(start >= 0, '系统提示词缺少 ## Using your tools 段落');
      const rest = system.slice(start + '## Using your tools'.length);
      const nextHeading = rest.indexOf('\n## ');
      const body = nextHeading >= 0 ? rest.slice(0, nextHeading) : rest;
      return body.split('\n').filter((line) => line.startsWith('- '));
    };

    /** 打开「简洁模式」配置面板并返回面板定位器。 */
    const openLitePresetConfig = async () => {
      const pluginsButton = page.getByRole('button', { name: '插件', exact: true });
      await pluginsButton.waitFor({ state: 'visible', timeout: 15000 });
      await pluginsButton.click();
      const panel = page.locator('[data-lite-preset-config="true"]');
      if (await panel.isVisible()) return panel;
      const rows = page.locator('[data-plugin-rows]');
      if (!(await rows.isVisible())) {
        const bundleNav = page.getByRole('button', { name: /DSH 实用工具组合包/ }).first();
        await bundleNav.waitFor({ state: 'visible', timeout: 15000 });
        await bundleNav.click();
      }
      await rows.waitFor({ state: 'visible', timeout: 15000 });
      assert.equal(
        await page
          .locator('[data-plugin-row$=":preset-lite"], [data-plugin-row="preset-lite"]')
          .count(),
        1,
        'Plugins 明细页缺少 preset-lite 行',
      );
      const configButton = page.getByRole('button', { name: '配置 简洁模式' });
      await configButton.waitFor({ state: 'visible', timeout: 15000 });
      await configButton.click();
      await panel.waitFor({ state: 'visible', timeout: 20000 });
      return panel;
    };

    /** 设置并保存两个简洁模式开关。 */
    const saveLitePresetSwitches = async (target: { subagent: boolean; web: boolean }) => {
      const panel = await openLitePresetConfig();
      const controls: Array<[string, boolean]> = [
        ['启用 subagent 与 send_message', target.subagent],
        ['启用 web_fetch 与 web_search', target.web],
      ];
      let changed = false;
      for (const [label, want] of controls) {
        const control = panel.getByRole('switch', { name: label });
        assert.equal(await control.count(), 1, `简洁模式配置页缺少开关 ${label}`);
        const current = (await control.getAttribute('aria-checked')) === 'true';
        if (current !== want) {
          await control.click();
          changed = true;
        }
      }
      if (changed) {
        await panel.getByRole('button', { name: '保存', exact: true }).click();
        await panel
          .getByText('已保存并生效。', { exact: true })
          .waitFor({ state: 'visible', timeout: 10000 });
      }
      return panel;
    };

    // 1. 核对默认开启的两个开关并截图
    const initialPanel = await openLitePresetConfig();
    assert.equal(
      await initialPanel.locator('[role="switch"]').count(),
      2,
      '简洁模式开关数量不是 2',
    );
    for (const label of ['启用 subagent 与 send_message', '启用 web_fetch 与 web_search']) {
      const control = initialPanel.getByRole('switch', { name: label });
      assert.equal(await control.getAttribute('aria-checked'), 'true', `开关 ${label} 默认未开启`);
    }
    await page.screenshot({ path: join(shots, 'lite-preset-config.png'), fullPage: true });

    // 2. 全开状态新建简洁模式会话，核对工具清单与提示词结构
    await selectWorkspaceDraft();
    await selectPreset('简洁模式');
    await sendMockPrompt('verify concise mode all enabled');
    const full = readLatestMockRequest();
    for (const expectedTool of [
      'read',
      'write',
      'edit',
      'glob',
      'grep',
      'read_image',
      'job_output',
      'job_list',
      'job_kill',
      'skill',
      'subagent',
      'send_message',
      'web_fetch',
    ]) {
      assert(
        full.toolNames.includes(expectedTool),
        `简洁模式全开时缺少 ${expectedTool}：${JSON.stringify(full.toolNames)}`,
      );
    }
    assert(
      full.toolNames.includes('bash') || full.toolNames.includes('pwsh'),
      `简洁模式工具列表缺少 shell 工具：${JSON.stringify(full.toolNames)}`,
    );
    assert(!full.system.includes('`@path`'), '简洁模式系统提示词仍包含 @path 条目');
    const fullItems = usingToolsItemsOf(full.system);
    const fullWebIdx = fullItems.findIndex(
      (line) => line.includes('`web_search`') && line.includes('`web_fetch`'),
    );
    const fullSubagentIdx = fullItems.findIndex(
      (line) => line.includes('`subagent`') && line.includes('`send_message`'),
    );
    assert(fullWebIdx >= 0, '全开状态 Using your tools 缺少 web 条目');
    assert.equal(
      fullSubagentIdx,
      fullItems.length - 1,
      `subagent 条目未位于 Using your tools 最后：${JSON.stringify(fullItems)}`,
    );
    assert(fullSubagentIdx > fullWebIdx, 'subagent 条目应位于 web 条目之后');
    for (const heading of [
      '## Scope and changes',
      '## Actions and risk',
      '## Execution and decisions',
      '## Verification and honesty',
      '## Communication',
    ]) {
      assert(full.system.includes(heading), `系统提示词缺少行为段 ${heading}`);
    }

    // 3. 关闭两个开关保存、刷新页面验证持久化，并在新建会话中核对裁剪结果
    await saveLitePresetSwitches({ subagent: false, web: false });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await dismissWelcome(page);
    const reloadedPanel = await openLitePresetConfig();
    for (const label of ['启用 subagent 与 send_message', '启用 web_fetch 与 web_search']) {
      assert.equal(
        await reloadedPanel.getByRole('switch', { name: label }).getAttribute('aria-checked'),
        'false',
        `刷新后开关 ${label} 未保持关闭`,
      );
    }

    await selectWorkspaceDraft();
    await selectPreset('简洁模式');
    await sendMockPrompt('verify concise mode both disabled');
    const bothOff = readLatestMockRequest();
    for (const disabledTool of ['subagent', 'send_message', 'web_search', 'web_fetch']) {
      assert(
        !bothOff.toolNames.includes(disabledTool),
        `双关状态下不应存在工具 ${disabledTool}：${JSON.stringify(bothOff.toolNames)}`,
      );
    }
    assert(!bothOff.system.includes('`@path`'), '双关状态仍包含 @path 条目');
    assert(!bothOff.system.includes('`subagent`'), '双关状态仍包含 subagent 提示词条目');
    assert(!bothOff.system.includes('`web_search`'), '双关状态仍包含 web_search 提示词条目');
    assert(
      !bothOff.system.includes('You are the root agent.'),
      '关闭 subagent 后不应再注入 lite-send-message 身份上下文',
    );

    // 4. 仅开启 subagent（关闭 web），验证新建会话只含 subagent/send_message 且指引在末尾
    await saveLitePresetSwitches({ subagent: true, web: false });
    await selectWorkspaceDraft();
    await selectPreset('简洁模式');
    await sendMockPrompt('verify concise mode subagent only');
    const subagentOnly = readLatestMockRequest();
    assert(subagentOnly.toolNames.includes('subagent'), '仅开 subagent 时缺少 subagent');
    assert(subagentOnly.toolNames.includes('send_message'), '仅开 subagent 时缺少 send_message');
    assert(!subagentOnly.toolNames.includes('web_search'), '关闭 web 时不应存在 web_search');
    assert(!subagentOnly.toolNames.includes('web_fetch'), '关闭 web 时不应存在 web_fetch');
    const subagentOnlyItems = usingToolsItemsOf(subagentOnly.system);
    assert(
      subagentOnlyItems.at(-1)?.includes('`subagent`') &&
        subagentOnlyItems.at(-1)?.includes('`send_message`'),
      '仅开 subagent 时该条目应位于 Using your tools 末尾',
    );
    assert(!subagentOnly.system.includes('`web_search`'), '关闭 web 时不应包含 web 提示词条目');

    // 5. 恢复双开，保障后续 E9/E10 处于默认全开状态
    await saveLitePresetSwitches({ subagent: true, web: true });
    await selectWorkspaceDraft();
    await selectPreset('简洁模式');
    await sendMockPrompt('verify concise mode restored');
    const restored = readLatestMockRequest();
    assert(restored.toolNames.includes('subagent'), '恢复双开后缺少 subagent');
    assert(restored.toolNames.includes('web_fetch'), '恢复双开后缺少 web_fetch');
    await page.screenshot({ path: join(shots, 'lite-preset-fixed.png'), fullPage: true });
    return {
      fullToolCount: full.toolNames.length,
      bothOffToolCount: bothOff.toolNames.length,
      subagentOnlyToolCount: subagentOnly.toolNames.length,
      restoredToolCount: restored.toolNames.length,
    };
  });

  await check('E9 模型步进行中发生工具变更后专用工具仍可调用', async () => {
    const ready = join(root, 'tool-step.ready');
    const release = join(root, 'tool-step.go');
    const evidence: Record<string, unknown> = {};
    for (const preset of ['标准模式', '简洁模式'] as const) {
      rmSync(ready, { force: true });
      rmSync(release, { force: true });
      await selectWorkspaceDraft();
      await selectPreset(preset);
      await submitPrompt(`[RDT_TOOL_STEP] ${preset}`);

      let flushMaxMs = 0;
      let syncMaxMs = 0;
      for (let step = 0; step < 2; step += 1) {
        await waitForFile(ready);
        rmSync(ready);
        // 宿主已为本步捕获工具引用，此时触发变更再放行工具调用。
        assert.equal((await probeRequest({ action: 'reset' })).status, 200, '重置探针失败');
        const stress = await probeRequest({ action: 'stress', iterations: 100 });
        assert.equal(stress.status, 200, `压力动作返回 HTTP ${stress.status}`);
        const probe = stress.body.probe;
        assert.equal(probe.batchesFlushed, 1, `批次刷新数 ${probe.batchesFlushed}`);
        assert.equal(probe.errors, 0, `探针错误数 ${probe.errors}`);
        assert.equal(probe.features?.slimShadowsRegistered ?? 0, 0, '无关变更重建了精简工具影子');
        assert.equal(probe.features?.searchShadowsRegistered ?? 0, 0, '无关变更重建了搜索工具影子');
        assert.equal(probe.features?.jobShadowsRegistered ?? 0, 0, '无关变更重建了后台任务影子');
        assert(probe.flushDurationMaxMs < 250, `刷新耗时 ${probe.flushDurationMaxMs}ms`);
        assert(probe.syncDurationMaxMs < 200, `同步耗时 ${probe.syncDurationMaxMs}ms`);
        flushMaxMs = Math.max(flushMaxMs, probe.flushDurationMaxMs);
        syncMaxMs = Math.max(syncMaxMs, probe.syncDurationMaxMs);
        writeFileSync(release, '');
      }
      await page.getByText('mock：已收到').last().waitFor({ state: 'visible', timeout: 30000 });

      const { resultOf } = readToolResults('rdt-step-1-1');
      for (let index = 0; index < 5; index += 1) resultOf(`rdt-step-0-${index}`);
      assert(resultOf('rdt-step-0-1').includes('sample.ts'), 'glob 未返回匹配文件');
      assert(resultOf('rdt-step-0-2').includes('sample.ts'), 'grep 未返回匹配内容');
      assert(resultOf('rdt-step-0-3').includes('rdt-step-shell'), 'shell 未返回命令输出');
      resultOf('rdt-step-1-0');
      assert(resultOf('rdt-step-1-1').includes('step.txt'), 'glob 未按 path 锚定');
      const written = readFileSync(join(WORKSPACE, 'notes', 'step.txt'), 'utf8');
      assert.equal(written.trim(), 'rdt-step-new', 'write 与 edit 未生效');
      rmSync(join(WORKSPACE, 'notes', 'step.txt'));
      evidence[preset] = { flushMaxMs, syncMaxMs };
    }
    await page.screenshot({ path: join(shots, 'e9-tool-step.png'), fullPage: true });
    return evidence;
  });

  await check('E10 glob 与 grep 相对 path 匹配', async () => {
    const external = join(dirname(WORKSPACE), 'external-repo');
    const externalShared = join(dirname(WORKSPACE), 'external-shared');
    rmSync(external, { recursive: true, force: true });
    rmSync(externalShared, { recursive: true, force: true });
    mkdirSync(join(external, '.git'), { recursive: true });
    writeFileSync(join(external, '.gitignore'), 'node_modules/\nvendor/\n**/dist/\n');
    const files = [
      'src/client/a.ts',
      'src/client/deep/b.ts',
      'src/c.ts',
      'src/dist/ignored.ts',
      'vendor/third-party/dist/v.js',
      'node_modules/.pnpm/pkg@1/node_modules/pkg/lib/x.ts',
      'node_modules/.pnpm/pkg@1/node_modules/pkg/dist/built.js',
      'node_modules/.pnpm/@scope+sub@1/node_modules/@scope/sub/dist/entry.js',
    ];
    for (let i = 0; i < 120; i += 1) files.push(`many/sub/${i}.txt`);
    for (const file of files) {
      mkdirSync(dirname(join(external, file)), { recursive: true });
      writeFileSync(join(external, file), 'needle\n');
    }
    mkdirSync(externalShared, { recursive: true });
    writeFileSync(join(externalShared, 'helper.ts'), 'needle\n');

    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    const pnpmPkg = join(external, 'node_modules/.pnpm/pkg@1/node_modules/pkg');
    const pnpmScoped = join(external, 'node_modules/.pnpm/@scope+sub@1/node_modules/@scope/sub');
    mkdirSync(join(external, 'node_modules/@scope'), { recursive: true });
    mkdirSync(join(external, 'node_modules/.pnpm/pkg@1/node_modules/@scope'), { recursive: true });
    mkdirSync(join(external, 'libs'), { recursive: true });
    symlinkSync(pnpmPkg, join(external, 'node_modules/pkg'), linkType);
    symlinkSync(pnpmScoped, join(external, 'node_modules/@scope/sub'), linkType);
    symlinkSync(
      pnpmScoped,
      join(external, 'node_modules/.pnpm/pkg@1/node_modules/@scope/sub'),
      linkType,
    );
    symlinkSync(externalShared, join(external, 'libs/shared'), linkType);

    interface SearchCase {
      readonly name: 'glob' | 'grep';
      readonly args: Record<string, string>;
      readonly has: readonly string[];
      readonly lacks?: readonly string[];
    }
    const cases: readonly SearchCase[] = [
      {
        name: 'glob',
        args: { path: external, pattern: 'src/client/*.ts' },
        has: ['a.ts'],
        lacks: ['b.ts', 'c.ts'],
      },
      {
        name: 'glob',
        args: { path: join(external, 'src'), pattern: 'client/**/*.ts' },
        has: ['a.ts', 'b.ts'],
        lacks: ['c.ts'],
      },
      { name: 'glob', args: { path: 'src', pattern: './*.ts' }, has: [join('src', 'sample.ts')] },
      {
        name: 'glob',
        args: { path: join(external, 'node_modules/pkg'), pattern: 'lib/*.ts' },
        has: [join('node_modules', 'pkg', 'lib', 'x.ts')],
      },
      {
        name: 'glob',
        args: { path: join(external, 'node_modules'), pattern: 'pkg/**' },
        has: [
          join('node_modules', 'pkg', 'lib', 'x.ts'),
          join('node_modules', 'pkg', 'dist', 'built.js'),
        ],
        lacks: ['entry.js'],
      },
      {
        name: 'glob',
        args: { path: join(external, 'node_modules/@scope'), pattern: '**/*' },
        has: [join('node_modules', '@scope', 'sub', 'dist', 'entry.js')],
      },
      {
        name: 'grep',
        args: { path: join(external, 'node_modules'), pattern: 'needle' },
        has: [
          join('node_modules', 'pkg', 'dist', 'built.js'),
          join('node_modules', '@scope', 'sub', 'dist', 'entry.js'),
        ],
        lacks: ['.pnpm'],
      },
      {
        name: 'grep',
        args: { path: join(external, 'node_modules/pkg'), pattern: 'needle' },
        has: [
          join('node_modules', 'pkg', 'lib', 'x.ts'),
          join('node_modules', 'pkg', 'dist', 'built.js'),
        ],
      },
      {
        name: 'grep',
        args: { path: join(external, 'node_modules/.pnpm'), pattern: 'needle' },
        has: ['Found 3 matches', 'built.js', 'entry.js'],
      },
      {
        name: 'glob',
        args: { path: join(external, 'libs'), pattern: '**/*.ts' },
        has: [join('libs', 'shared', 'helper.ts')],
      },
      {
        name: 'grep',
        args: { path: join(external, 'libs'), pattern: 'needle' },
        has: ['Found 1 match', join('libs', 'shared', 'helper.ts')],
      },
      {
        name: 'glob',
        args: { path: join(external, 'vendor/third-party'), pattern: '**/*.js' },
        has: [join('vendor', 'third-party', 'dist', 'v.js')],
      },
      {
        name: 'grep',
        args: { path: join(external, 'vendor/third-party'), pattern: 'needle' },
        has: ['Found 1 match', join('vendor', 'third-party', 'dist', 'v.js')],
      },
      {
        name: 'grep',
        args: { path: external, include: 'src/client/*.ts', pattern: 'needle' },
        has: ['Found 1 match', 'a.ts'],
        lacks: ['b.ts', 'c.ts'],
      },
      {
        name: 'grep',
        args: { path: join(external, 'src'), pattern: 'needle' },
        has: ['a.ts', 'b.ts', 'c.ts'],
        lacks: ['ignored.ts'],
      },
      {
        name: 'grep',
        args: { path: join(external, 'src/c.ts'), pattern: 'needle' },
        has: ['Found 1 match', 'c.ts'],
      },
      {
        name: 'glob',
        args: { path: external, pattern: 'client/*.ts' },
        has: ['No files found', 'client/*.ts', external],
      },
      {
        name: 'grep',
        args: { path: external, include: '*.md', pattern: 'needle' },
        has: ['No matches found', '*.md', external],
      },
      {
        name: 'glob',
        args: { pattern: `${external.replaceAll('\\', '/')}/src/*.ts` },
        has: ['Error', 'into path'],
      },
      {
        name: 'glob',
        args: { path: join(external, 'missing'), pattern: '*' },
        has: ['Error', 'path does not exist'],
      },
      { name: 'grep', args: { path: external, pattern: '(' }, has: ['Error', 'rejected'] },
      {
        name: 'glob',
        args: { path: join(external, 'many'), pattern: 'sub/*.txt' },
        has: ['Showing 100 of 120 paths', 'stored at: '],
      },
    ];
    writeFileSync(join(root, 'tool-calls.json'), JSON.stringify(cases));
    const lastId = `rdt-call-${cases.length - 1}`;
    for (const preset of ['标准模式', '简洁模式'] as const) {
      await selectWorkspaceDraft();
      await selectPreset(preset);
      await submitPrompt(`[RDT_TOOL_CALLS] ${preset}`);
      await page.getByText('mock：已收到').last().waitFor({ state: 'visible', timeout: 60000 });
      const { system, resultOf } = readToolResults(lastId);
      for (const [index, item] of cases.entries()) {
        const text = resultOf(`rdt-call-${index}`);
        const label = `${preset} ${item.name} ${JSON.stringify(item.args)}：${text}`;
        for (const part of item.has) assert(text.includes(part), `缺少 ${part}；${label}`);
        for (const part of item.lacks ?? []) assert(!text.includes(part), `多出 ${part}；${label}`);
      }
      const saved = /stored at: (.+?-glob-results\.txt)/.exec(resultOf(lastId))?.[1];
      assert(saved !== undefined, '超量结果缺少保存路径');
      assert.equal(readFileSync(saved, 'utf8').trim().split('\n').length, 120, '完整结果条数不符');
      if (preset === '标准模式') {
        for (const guidance of ['Use the glob tool', 'Use the grep tool']) {
          assert.equal(
            system.split(guidance).length - 1,
            1,
            `系统提示词中「${guidance}」应出现一次`,
          );
        }
      }
    }

    const code = `const found = await tools.glob(${JSON.stringify(cases[0]?.args)}); console.log(JSON.stringify(found));`;
    writeFileSync(
      join(root, 'tool-calls.json'),
      JSON.stringify([{ name: 'run_code', args: { code, description: 'Search files' } }]),
    );
    await selectWorkspaceDraft();
    await selectPreset('PTC 模式');
    await submitPrompt('[RDT_TOOL_CALLS] PTC 模式');
    await page.getByText('mock：已收到').last().waitFor({ state: 'visible', timeout: 60000 });
    const ptc = readToolResults('rdt-call-0').resultOf('rdt-call-0');
    assert(ptc.includes('a.ts') && !ptc.includes('b.ts'), `PTC 会话的 glob 结果不符：${ptc}`);
    await page.screenshot({ path: join(shots, 'e10-better-search.png'), fullPage: true });
    return { calls: cases.length };
  });

  await check('E11 关闭更好的 grep & glob 开关后其余能力继续同步', async () => {
    const openConfig = async () => {
      await page.getByRole('button', { name: '插件', exact: true }).click();
      const bundle = page.getByRole('button', { name: 'DSH 实用工具组合包', exact: true }).first();
      await bundle.waitFor({ state: 'visible', timeout: 20000 });
      await bundle.click();
      await page.waitForTimeout(800);
      const config = page.getByRole('button', { name: '配置 Agent 优化' });
      await config.waitFor({ state: 'visible', timeout: 20000 });
      await config.click();
      const panel = page.locator('[data-agent-optimization-config="true"]');
      await panel.waitFor({ state: 'visible', timeout: 20000 });
      return panel;
    };
    const setSearch = async (panel: Locator, enabled: boolean): Promise<void> => {
      const control = panel.getByRole('switch', { name: '更好的 grep & glob' });
      await control.waitFor({ state: 'visible', timeout: 15000 });
      if ((await control.getAttribute('aria-checked')) !== String(enabled)) {
        await control.click();
        await panel.getByRole('button', { name: '保存', exact: true }).click();
        await panel
          .getByText('已保存并生效。', { exact: true })
          .waitFor({ state: 'visible', timeout: 10000 });
      }
    };
    const stressSyncs = async (listeners: number): Promise<Record<string, number>> => {
      await waitForProbe((probe) => probe.activeListeners === listeners);
      await probeRequest({ action: 'reset' });
      const stress = await probeRequest({ action: 'stress', iterations: 20 });
      assert.equal(stress.status, 200, `压力动作返回 HTTP ${stress.status}`);
      return stress.body.probe.syncs;
    };
    const globExternal = async (label: string): Promise<string> => {
      writeFileSync(
        join(root, 'tool-calls.json'),
        JSON.stringify([
          {
            name: 'glob',
            args: { path: join(dirname(WORKSPACE), 'external-repo'), pattern: 'src/client/*.ts' },
          },
        ]),
      );
      await selectWorkspaceDraft();
      await selectPreset('标准模式');
      await submitPrompt(`[RDT_TOOL_CALLS] ${label}`);
      await page.getByText('mock：已收到').last().waitFor({ state: 'visible', timeout: 60000 });
      return readToolResults('rdt-call-0').resultOf('rdt-call-0');
    };
    const otherSyncs = { slimToolSchema: 1, jobBackgroundWait: 1, bashInsteadOfPwsh: 1 };

    const panel = await openConfig();
    await setSearch(panel, false);
    assert.deepEqual(await stressSyncs(3), otherSyncs);
    // 宿主按会话工作目录匹配 pattern；此断言失败表示宿主行为已变化，按 packages/practical-tool-bundle/docs/known-risks.md 核对。
    assert.equal(await globExternal('search off'), 'No files found', '关闭后未恢复宿主 glob');

    await setSearch(await openConfig(), true);
    assert.deepEqual(await stressSyncs(4), { ...otherSyncs, betterSearch: 1 });
    assert((await globExternal('search on')).includes('a.ts'), '重新开启后搜索未生效');
    return { restored: true };
  });

  await check('E14 允许Shell并行在标准、简洁与 PTC 会话生效并支持热关闭恢复串行', async () => {
    const probeScript = join(WORKSPACE, 'notes', 'rdt-parallel-probe.mjs');
    writeFileSync(
      probeScript,
      [
        "const tag = process.argv[2] ?? 'x';",
        'const start = Date.now();',
        'setTimeout(() => {',
        "  process.stdout.write(JSON.stringify({ tag, start, end: Date.now() }) + '\\n');",
        '}, 1200);',
        '',
      ].join('\n'),
    );

    interface TimingSpan {
      tag: string;
      start: number;
      end: number;
    }

    const extractTiming = (text: string, tag: 'A' | 'B'): TimingSpan => {
      const pattern = new RegExp(`\\{"tag":"${tag}","start":(\\d+),"end":(\\d+)\\}`);
      const match = pattern.exec(text);
      assert(match !== null, `未在工具结果中解析到 ${tag} 时间戳：${text}`);
      return { tag, start: Number(match[1]), end: Number(match[2]) };
    };

    const runNativeProbe = async (
      preset: '标准模式' | '简洁模式',
      label: string,
    ): Promise<{ a: TimingSpan; b: TimingSpan; overlapMs: number }> => {
      await selectWorkspaceDraft();
      await selectPreset(preset);
      await submitPrompt(`[RDT_PARALLEL_SHELL] ${label}`);
      await page.getByText('mock：已收到').last().waitFor({ state: 'visible', timeout: 60000 });
      const { resultOf } = readToolResults('rdt-par-1');
      const a = extractTiming(resultOf('rdt-par-0'), 'A');
      const b = extractTiming(resultOf('rdt-par-1'), 'B');
      const overlapMs = Math.min(a.end, b.end) - Math.max(a.start, b.start);
      return { a, b, overlapMs };
    };

    const runPtcProbe = async (
      label: string,
    ): Promise<{ a: TimingSpan; b: TimingSpan; overlapMs: number }> => {
      await selectWorkspaceDraft();
      await selectPreset('PTC 模式');
      await submitPrompt(`[RDT_PARALLEL_SHELL] ${label}`);
      await page.getByText('mock：已收到').last().waitFor({ state: 'visible', timeout: 60000 });
      const text = readToolResults('rdt-par-ptc-0').resultOf('rdt-par-ptc-0');
      const firstLine = text.split('\n').find((line) => line.trim().startsWith('{')) ?? text;
      const parsed = JSON.parse(firstLine) as {
        a?: { stdout?: { text?: string } };
        b?: { stdout?: { text?: string } };
      };
      const a = extractTiming(parsed.a?.stdout?.text ?? '', 'A');
      const b = extractTiming(parsed.b?.stdout?.text ?? '', 'B');
      const overlapMs = Math.min(a.end, b.end) - Math.max(a.start, b.start);
      return { a, b, overlapMs };
    };

    const setParallelShell = async (enabled: boolean): Promise<void> => {
      await page.getByRole('button', { name: '插件', exact: true }).click();
      const bundle = page.getByRole('button', { name: 'DSH 实用工具组合包', exact: true }).first();
      await bundle.waitFor({ state: 'visible', timeout: 20000 });
      await bundle.click();
      await page.waitForTimeout(800);
      const configBtn = page.getByRole('button', { name: '配置 Agent 优化' });
      await configBtn.waitFor({ state: 'visible', timeout: 20000 });
      await configBtn.click();
      const panel = page.locator('[data-agent-optimization-config="true"]');
      await panel.waitFor({ state: 'visible', timeout: 20000 });
      const sw = panel.getByRole('switch', { name: '允许Shell并行' });
      const checked = (await sw.getAttribute('aria-checked')) === 'true';
      if (checked !== enabled) {
        await sw.click();
        await panel.getByRole('button', { name: '保存', exact: true }).click();
        await panel
          .getByText('已保存并生效。', { exact: true })
          .waitFor({ state: 'visible', timeout: 10000 });
      }
    };

    try {
      const standardOn = await runNativeProbe('标准模式', 'standard-on');
      assert(
        standardOn.overlapMs > 100,
        `标准模式开启允许Shell并行时应重叠执行，实际 overlapMs=${standardOn.overlapMs} (${JSON.stringify(standardOn)})`,
      );
      const liteOn = await runNativeProbe('简洁模式', 'lite-on');
      assert(
        liteOn.overlapMs > 100,
        `简洁模式开启允许Shell并行时应重叠执行，实际 overlapMs=${liteOn.overlapMs} (${JSON.stringify(liteOn)})`,
      );
      const ptcOn = await runPtcProbe('ptc-on');
      assert(
        ptcOn.overlapMs > 100,
        `PTC 模式开启允许Shell并行时应重叠执行，实际 overlapMs=${ptcOn.overlapMs} (${JSON.stringify(ptcOn)})`,
      );

      await setParallelShell(false);
      const standardOff = await runNativeProbe('标准模式', 'standard-off');
      assert(
        standardOff.overlapMs <= 20,
        `关闭允许Shell并行后标准模式应退回串行执行，实际 overlapMs=${standardOff.overlapMs} (${JSON.stringify(standardOff)})`,
      );

      await setParallelShell(true);
      const standardRestored = await runNativeProbe('标准模式', 'standard-restored');
      assert(
        standardRestored.overlapMs > 100,
        `重新开启允许Shell并行后应恢复并行执行，实际 overlapMs=${standardRestored.overlapMs} (${JSON.stringify(standardRestored)})`,
      );
      return {
        standardOnOverlapMs: standardOn.overlapMs,
        liteOnOverlapMs: liteOn.overlapMs,
        ptcOnOverlapMs: ptcOn.overlapMs,
        standardOffOverlapMs: standardOff.overlapMs,
        standardRestoredOverlapMs: standardRestored.overlapMs,
      };
    } finally {
      await setParallelShell(true).catch(() => undefined);
      rmSync(probeScript, { force: true });
    }
  });

  await check('E15 mock 内联指令控制文本、单/多工具调用与错误拦截', async () => {
    await selectWorkspaceDraft();
    await selectPreset('标准模式');
    await submitPrompt('MOCK_TEXT:内联定向回复');
    await page
      .getByText('内联定向回复', { exact: true })
      .last()
      .waitFor({ state: 'visible', timeout: 30000 });
    await submitPrompt('普通消息恢复默认');
    await page.getByText('mock：已收到').last().waitFor({ state: 'visible', timeout: 30000 });

    await selectWorkspaceDraft();
    await selectPreset('标准模式');
    await submitPrompt(
      'MOCK_TOOL:read {"file_path":"README.md"}\nMOCK_TOOL:read {"file_path":"notes/hello.txt"}',
    );
    await page
      .getByText('mock：工具返回', { exact: false })
      .last()
      .waitFor({ state: 'visible', timeout: 60000 });
    await page
      .getByText('isolated workspace sample text', { exact: false })
      .last()
      .waitFor({ state: 'visible', timeout: 30000 });
    await page
      .getByText('Isolated sample workspace', { exact: false })
      .last()
      .waitFor({ state: 'visible', timeout: 30000 });

    await submitPrompt('MOCK_TOOL:missing_tool {"a":1}');
    await page
      .getByText('mock：工具不可用 (missing_tool)', { exact: true })
      .last()
      .waitFor({ state: 'visible', timeout: 30000 });
    return { multiTool: true, blocked: 'missing_tool' };
  });

  await check('E17 有消息空闲会话显示继续三角并支持快捷继续与开关还原', async () => {
    const requestsPath = join(root, 'requests.jsonl');
    const countRequests = () =>
      existsSync(requestsPath)
        ? readFileSync(requestsPath, 'utf8')
            .split('\n')
            .filter((line) => line.trim() !== '').length
        : 0;
    const continueButton = page.getByRole('button', { name: '继续生成' }).last();
    const sendButton = page.getByRole('button', { name: '发送消息' }).last();
    const replyText = page.getByText('mock：已收到', { exact: true });
    const userRows = page.locator('[data-chat-flow-kind="user"]');
    const receipt = page.getByText('已请求继续生成', { exact: true });
    const historyLines = Array.from({ length: 32 }, (_, index) => `历史消息占位行 ${index + 1}`);
    const longMockReply = (headline: string) =>
      formatMockText([headline, ...historyLines].join('\n\n'));
    const waitLongReply = (headline: string) =>
      page
        .getByText(headline, { exact: true })
        .last()
        .waitFor({ state: 'visible', timeout: 30000 });
    const assertScrollableAtTop = async (label: string) => {
      await scrollChatToTop();
      const metrics = await readChatScrollMetrics();
      assert(metrics !== null && metrics.floor > 0, `${label}前会话应可滚动`);
      assert(metrics.top < 10, `${label}前应处于对话顶部：${metrics.top}`);
    };

    await selectWorkspaceDraft();
    await selectPreset('标准模式');
    assert.equal(await continueButton.count(), 0, '空白会话不应显示继续三角');
    assert.equal(await sendButton.isDisabled(), true, '空白会话发送按钮应保持禁用');

    await submitPrompt(longMockReply('文本回复触发继续按钮'));
    await waitLongReply('文本回复触发继续按钮');
    await continueButton.waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(await continueButton.isDisabled(), false, '正常完成后继续按钮应可用');
    const repliesBeforeText = await replyText.count();
    const usersBeforeText = await userRows.count();
    const requestsBeforeText = countRequests();
    await assertScrollableAtTop('文本继续');
    await continueButton.click();
    await waitForLocatorCount(userRows, usersBeforeText + 1, 15000);
    await assertChatAtBottom('文本继续');
    const continueUserText = (await userRows.last().innerText()).split('\n')[0]?.trim();
    assert.equal(
      continueUserText,
      'continue',
      `继续消息内容不符：${await userRows.last().innerText()}`,
    );
    await waitForLocatorCount(replyText, repliesBeforeText + 1, 30000);
    const deadlineText = Date.now() + 15000;
    while (Date.now() < deadlineText && countRequests() <= requestsBeforeText) {
      await page.waitForTimeout(150);
    }
    assert(countRequests() > requestsBeforeText, '点击继续后未产生新的模型请求');
    await assertChatAtBottom('文本继续回复后');
    await continueButton.waitFor({ state: 'visible', timeout: 15000 });
    await page.screenshot({ path: join(shots, 'e17-continue-text.png'), fullPage: true });

    await selectWorkspaceDraft();
    await selectPreset('标准模式');
    await submitPrompt(longMockReply('中止前历史回复'));
    await waitLongReply('中止前历史回复');
    await submitPrompt(continueAbortCommand);
    const stopButton = page.getByRole('button', { name: '停止生成' }).last();
    await stopButton.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(800);
    await stopButton.click();
    await continueButton.waitFor({ state: 'visible', timeout: 20000 });
    const requestsBeforeAbort = countRequests();
    assert.equal(await receipt.count(), 0, '中止继续点击前不应出现空继续回执');
    await assertScrollableAtTop('中止继续');
    await continueButton.click();
    await receipt.last().waitFor({ state: 'visible', timeout: 15000 });
    await assertChatAtBottom('中止继续');
    const deadlineAbort = Date.now() + 15000;
    while (Date.now() < deadlineAbort && countRequests() <= requestsBeforeAbort) {
      await page.waitForTimeout(150);
    }
    assert(countRequests() > requestsBeforeAbort, '中止后点击继续未产生新的模型请求');
    await page
      .getByText('mock：工具返回', { exact: false })
      .last()
      .waitFor({ state: 'visible', timeout: 30000 });
    await assertChatAtBottom('中止继续回复后');
    await continueButton.waitFor({ state: 'visible', timeout: 15000 });

    await selectWorkspaceDraft();
    await selectPreset('标准模式');
    await submitPrompt(longMockReply('报错前历史回复'));
    await waitLongReply('报错前历史回复');
    await submitPrompt(
      formatMockTurn([
        { kind: 'tool-calls', calls: [{ name: 'read', args: { file_path: 'README.md' } }] },
        { kind: 'finish-error', message: 'mock forced error' },
      ]),
    );
    await page
      .locator('[data-chat-flow-kind="turn-error"]')
      .last()
      .waitFor({ state: 'visible', timeout: 20000 });
    await continueButton.waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(await receipt.count(), 0, '点击前不应出现空继续回执');
    await assertScrollableAtTop('报错继续');
    await continueButton.click();
    await receipt.last().waitFor({ state: 'visible', timeout: 15000 });
    await assertChatAtBottom('报错继续');
    await page.screenshot({ path: join(shots, 'e17-continue-empty.png'), fullPage: true });

    const continueRowKey = await page.evaluate(() => {
      const active = document.querySelector(
        '[data-row-key^="session:"][aria-current="true"], [data-row-key^="session:"][data-active="true"]',
      );
      const first = active ?? document.querySelector('[data-row-key^="session:"]');
      return first?.getAttribute('data-row-key') ?? null;
    });
    assert(continueRowKey !== null, '找不到继续测试会话的侧栏条目');

    await page.getByRole('button', { name: '插件', exact: true }).click();
    const bundle = page.getByRole('button', { name: 'DSH 实用工具组合包', exact: true }).first();
    await bundle.waitFor({ state: 'visible', timeout: 20000 });
    await bundle.click();
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: '配置 体验优化' }).click();
    const panel = page.locator('[data-experience-optimization-config="true"]');
    await panel.waitFor({ state: 'visible', timeout: 20000 });
    await page.getByRole('switch', { name: '快捷继续会话' }).click();
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await panel
      .getByText('已保存并生效。', { exact: true })
      .waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForFunction(
      async () => {
        const res = await fetch('/api/dsh-practical-tools/status', { credentials: 'same-origin' });
        const json = (await res.json()) as { rows?: { continueSession?: unknown } };
        return json?.rows?.continueSession === false;
      },
      undefined,
      { timeout: 15000 },
    );
    await page.locator(`[data-row-key="${continueRowKey}"]`).first().click();
    await page.waitForFunction(
      () => document.querySelector('button[aria-label="继续生成"]') === null,
      undefined,
      { timeout: 15000 },
    );
    assert.equal(await sendButton.isDisabled(), true, '关闭开关后发送按钮应恢复禁用');

    await page.getByRole('button', { name: '插件', exact: true }).click();
    await bundle.waitFor({ state: 'visible', timeout: 20000 });
    await bundle.click();
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: '配置 体验优化' }).click();
    await panel.waitFor({ state: 'visible', timeout: 20000 });
    await page.getByRole('switch', { name: '快捷继续会话' }).click();
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await panel
      .getByText('已保存并生效。', { exact: true })
      .waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForFunction(
      async () => {
        const res = await fetch('/api/dsh-practical-tools/status', { credentials: 'same-origin' });
        const json = (await res.json()) as { rows?: { continueSession?: unknown } };
        return json?.rows?.continueSession === true;
      },
      undefined,
      { timeout: 15000 },
    );
    await page.locator(`[data-row-key="${continueRowKey}"]`).first().click();
    await continueButton.waitFor({ state: 'visible', timeout: 15000 });
    await page.screenshot({ path: join(shots, 'e17-continue-switch.png'), fullPage: true });
    return {
      textContinue: true,
      abortContinue: true,
      abortCommand: continueAbortCommand,
      emptyContinue: true,
      toggle: true,
    };
  });

  await check('E16 更宽的右栏不挤压对话区并按左侧栏边界拖拽', async () => {
    /** 读取 frame、左侧栏、中间列、右侧栏面板与覆盖标记的几何快照。 */
    const readGeometry = () =>
      page.evaluate(() => {
        const frame = document.querySelector('div:has(> [data-rightbar-col])');
        const rightbarCol = document.querySelector('[data-rightbar-col]');
        const center = rightbarCol ? rightbarCol.previousElementSibling : null;
        const sidebar = center ? center.previousElementSibling : null;
        const panel = document.querySelector('[data-sidebar-right-panel]');
        const frameRect = frame ? frame.getBoundingClientRect() : null;
        const centerRect = center ? center.getBoundingClientRect() : null;
        const sidebarRect = sidebar ? sidebar.getBoundingClientRect() : null;
        const panelRect = panel ? panel.getBoundingClientRect() : null;
        return {
          frameLeft: frameRect ? frameRect.left : 0,
          frameRight: frameRect ? frameRect.right : 0,
          frameWidth: frameRect ? frameRect.width : 0,
          centerLeft: centerRect ? centerRect.left : 0,
          centerTop: centerRect ? centerRect.top : 0,
          centerWidth: centerRect ? centerRect.width : 0,
          centerHeight: centerRect ? centerRect.height : 0,
          sidebarRight: sidebarRect ? sidebarRect.right : 0,
          sidebarWidth: sidebarRect ? sidebarRect.width : 0,
          panelLeft: panelRect ? panelRect.left : 0,
          panelWidth: panelRect ? panelRect.width : 0,
          overlay: frame ? frame.getAttribute('data-ptb-rightbar-overlay') : null,
          sidebarCollapsed: frame ? frame.hasAttribute('data-sidebar-collapsed') : false,
          masks: document.querySelectorAll('[data-sidebar-mask]').length,
          stylePresent: document.getElementById('dsh-rightbar-overlay-style') !== null,
          panelOpen:
            document.querySelector('[data-sidebar-right-panel][data-sidebar-right-open]') !== null,
        };
      });
    /** 等待右侧栏完成收起。 */
    const waitPanelClosed = () =>
      page.waitForFunction(
        () =>
          document.querySelector('[data-sidebar-right-panel][data-sidebar-right-open]') === null,
        undefined,
        { timeout: 10000 },
      );
    const toggleOverlay = async (expectEnabled: boolean) => {
      await page.getByRole('button', { name: '插件', exact: true }).click();
      const bundle = page.getByRole('button', { name: 'DSH 实用工具组合包', exact: true }).first();
      await bundle.waitFor({ state: 'visible', timeout: 20000 });
      await bundle.click();
      await page.waitForTimeout(600);
      await page.getByRole('button', { name: '配置 体验优化' }).click();
      const panel = page.locator('[data-experience-optimization-config="true"]');
      await panel.waitFor({ state: 'visible', timeout: 20000 });
      await page.getByRole('switch', { name: '更宽的右栏' }).click();
      await page.getByRole('button', { name: '保存', exact: true }).click();
      await panel
        .getByText('已保存并生效。', { exact: true })
        .waitFor({ state: 'visible', timeout: 10000 });
      await page.waitForFunction(
        (expected) => (document.getElementById('dsh-rightbar-overlay-style') !== null) === expected,
        expectEnabled,
        { timeout: 15000 },
      );
      await page.waitForFunction(
        (expected) =>
          (document
            .querySelector('div:has(> [data-rightbar-col])')
            ?.getAttribute('data-ptb-rightbar-overlay') ===
            'on') ===
          expected,
        expectEnabled,
        { timeout: 15000 },
      );
    };
    /** 从插件页回到最近的会话。 */
    const backToConversation = async () => {
      await page.locator('[data-row-key^="session:"]').first().click();
      await page.waitForTimeout(800);
    };

    // 展开左侧栏并收起右侧栏，取基线几何。
    const initial = await readGeometry();
    if (initial.sidebarCollapsed) {
      await page.locator('button[data-sidebar-toggle]').first().click();
      await page.waitForFunction(
        () =>
          document
            .querySelector('div:has(> [data-rightbar-col])')
            ?.hasAttribute('data-sidebar-collapsed') === false,
        undefined,
        { timeout: 10000 },
      );
      await page.waitForTimeout(300);
    }
    if ((await page.locator('[data-sidebar-right-panel][data-sidebar-right-open]').count()) > 0) {
      await page.locator('[data-sidebar-right-toggle]').first().click();
      await waitPanelClosed();
      await page.waitForTimeout(300);
    }
    const baseline = await readGeometry();
    assert.equal(baseline.stylePresent, true, '更宽的右栏样式表未注入');

    // 展开右侧栏：对话区宽度不变、无遮罩。
    await page.locator('[data-sidebar-right-expand]').first().click();
    await page
      .locator('[data-sidebar-right-panel][data-sidebar-right-open]')
      .first()
      .waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(400);
    const opened = await readGeometry();
    assert.equal(opened.overlay, 'on', '展开右侧栏后覆盖标记未生效');
    assert.ok(
      Math.abs(opened.centerWidth - baseline.centerWidth) <= 1,
      `展开右侧栏挤压了对话区：${baseline.centerWidth} -> ${opened.centerWidth}`,
    );
    assert.equal(opened.masks, 0, '右侧栏覆盖不应出现遮罩');

    // 点击对话区空白处，右侧栏保持展开。
    await page.mouse.click(
      opened.centerLeft + 30,
      opened.centerTop + Math.min(200, opened.centerHeight / 2),
    );
    await page.waitForTimeout(300);
    const afterClick = await readGeometry();
    assert.equal(afterClick.panelOpen, true, '点击对话区后右侧栏被收起');
    assert.equal(afterClick.masks, 0, '点击对话区后出现了遮罩');

    // 拖拽右侧栏手柄到最宽：左缘停在左侧栏右缘，对话区宽度不变。
    const rightHandle = page.locator('[data-side="rightbar"]').first();
    await rightHandle.waitFor({ state: 'visible', timeout: 10000 });
    const rightHandleBox = await rightHandle.boundingBox();
    assert(rightHandleBox !== null, '找不到右侧栏拖拽手柄');
    const dragY = rightHandleBox.y + rightHandleBox.height / 2;
    await page.mouse.move(rightHandleBox.x + rightHandleBox.width / 2, dragY);
    await page.mouse.down();
    await page.mouse.move(Math.max(0, opened.sidebarRight - 60), dragY, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    const maxed = await readGeometry();
    assert.ok(
      Math.abs(maxed.panelLeft - maxed.sidebarRight) <= 2,
      `右侧栏左缘未停在左侧栏右缘：panelLeft=${maxed.panelLeft}, sidebarRight=${maxed.sidebarRight}`,
    );
    assert.ok(
      Math.abs(maxed.panelWidth - (maxed.frameRight - maxed.sidebarRight)) <= 3,
      `右侧栏未撑满对话区：panelWidth=${maxed.panelWidth}, available=${maxed.frameRight - maxed.sidebarRight}`,
    );
    assert.ok(
      Math.abs(maxed.centerWidth - baseline.centerWidth) <= 1,
      `拖宽右侧栏挤压了对话区：${baseline.centerWidth} -> ${maxed.centerWidth}`,
    );
    await page.screenshot({ path: join(shots, 'e16-rightbar-overlay-on.png'), fullPage: true });

    // 拖宽左侧栏：右侧栏即时收缩且不覆盖左侧栏。
    const sidebarHandle = page.locator('[data-side="sidebar"]').first();
    const sidebarHandleBox = await sidebarHandle.boundingBox();
    assert(sidebarHandleBox !== null, '找不到左侧栏拖拽手柄');
    const sidebarY = sidebarHandleBox.y + sidebarHandleBox.height / 2;
    await page.mouse.move(sidebarHandleBox.x + sidebarHandleBox.width / 2, sidebarY);
    await page.mouse.down();
    await page.mouse.move(sidebarHandleBox.x + sidebarHandleBox.width / 2 + 80, sidebarY, {
      steps: 8,
    });
    await page.mouse.up();
    await page.waitForTimeout(500);
    const resized = await readGeometry();
    assert.ok(
      resized.sidebarWidth > maxed.sidebarWidth + 40,
      `左侧栏未变宽：${maxed.sidebarWidth} -> ${resized.sidebarWidth}`,
    );
    assert.ok(
      resized.panelLeft >= resized.sidebarRight - 1,
      `左侧栏变宽后右侧栏覆盖了左侧栏：panelLeft=${resized.panelLeft}, sidebarRight=${resized.sidebarRight}`,
    );
    assert.ok(resized.panelWidth < maxed.panelWidth, '左侧栏变宽后右侧栏未收缩');

    // 收起右侧栏，记录覆盖模式下的完整对话区宽度。
    await page.locator('[data-sidebar-right-toggle]').first().click();
    await waitPanelClosed();
    await page.waitForTimeout(300);
    const centerFull = (await readGeometry()).centerWidth;

    // 关闭开关：样式与标记移除，右侧栏恢复挤压对话区。
    await toggleOverlay(false);
    const statusOff = await api('/api/dsh-practical-tools/status');
    assert.equal(statusOff.body?.rows?.rightbarOverlay, false, '状态路由未反映更宽的右栏关闭');
    assert.equal(statusOff.body?.rows?.classicMarkdown, true, '关闭更宽的右栏影响了同行开关');
    await backToConversation();
    await page.locator('[data-sidebar-right-expand]').first().click();
    await page
      .locator('[data-sidebar-right-panel][data-sidebar-right-open]')
      .first()
      .waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(400);
    const offOpened = await readGeometry();
    assert.equal(offOpened.overlay, null, '关闭后覆盖标记未移除');
    assert.equal(offOpened.stylePresent, false, '关闭后覆盖样式表未移除');
    assert.ok(
      offOpened.centerWidth < centerFull - 100,
      `关闭后右侧栏未挤占对话区：${centerFull} -> ${offOpened.centerWidth}`,
    );
    await page.screenshot({ path: join(shots, 'e16-rightbar-overlay-off.png'), fullPage: true });

    // 重新开启开关：恢复不挤压表现。
    await toggleOverlay(true);
    await backToConversation();
    const onAgain = await readGeometry();
    assert.equal(onAgain.overlay, 'on', '重新开启后覆盖标记未恢复');
    assert.ok(
      Math.abs(onAgain.centerWidth - centerFull) <= 1,
      `重新开启后未恢复不挤压：${centerFull} -> ${onAgain.centerWidth}`,
    );

    // 收尾：闭合右侧栏，避免影响后续用例。
    if (onAgain.panelOpen) {
      await page.locator('[data-sidebar-right-toggle]').first().click();
      await waitPanelClosed();
      await page.waitForTimeout(300);
    }
    return {
      baselineCenter: baseline.centerWidth,
      openedCenter: opened.centerWidth,
      maxedWidth: maxed.panelWidth,
      resizedWidth: resized.panelWidth,
      squeezedCenter: offOpened.centerWidth,
      restoredCenter: onAgain.centerWidth,
    };
  });

  await check('C4 控制台无 error', async () => {
    assert.deepEqual(
      consoleErrors,
      [],
      `控制台有 ${consoleErrors.length} 条 error：${consoleErrors[0] ?? ''}`,
    );
    return { errors: 0 };
  });

  await check('B1 清理会话路由拒绝空请求体', async () => {
    const answer = await api('/api/dsh-practical-tools/sweep', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    assert.equal(answer.status, 400, `空请求体应返回 400，实际 ${answer.status}`);
    assert.equal(answer.body?.ok, false, '空请求体应回答 ok:false');
    return { status: answer.status };
  });

  await check('B2 清理会话路由返回计数', async () => {
    const answer = await api('/api/dsh-practical-tools/sweep', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: [], keepIds: [] }),
    });
    assert.equal(answer.status, 200, `清理路由返回 HTTP ${answer.status}`);
    assert.equal(answer.body?.ok, true, '清理路由应回答 ok:true');
    for (const key of ['archived', 'deleted', 'skipped', 'deferred', 'failed'])
      assert.equal(typeof answer.body?.[key], 'number', `清理结果缺少 ${key}`);
    return {
      archived: answer.body.archived,
      deleted: answer.body.deleted,
      skipped: answer.body.skipped,
      deferred: answer.body.deferred,
    };
  });

  await check('B3 重启 info 路由返回进程信息', async () => {
    const answer = await api('/api/dsh-practical-tools/restart/info');
    assert.equal(answer.status, 200, `重启 info 返回 HTTP ${answer.status}`);
    assert.equal(typeof answer.body?.pid, 'number', '重启 info 缺少 pid');
    assert.equal(typeof answer.body?.startedAt, 'number', '重启 info 缺少 startedAt');
    assert.match(String(answer.body?.runtime), /^(web|desktop)$/, '重启 info 的 runtime 不合法');
    return { pid: answer.body.pid, runtime: answer.body.runtime };
  });

  await check('B4 已移除的手机样式表路由返回 404', async () => {
    const answer = await api('/api/dsh-practical-tools/mobile.css');
    assert.equal(answer.status, 404, `手机样式表路由应返回 404，实际 ${answer.status}`);
    return { status: answer.status };
  });

  await check('B5 已删除的调度状态路由返回 404', async () => {
    const answer = await api('/api/dsh-practical-tools/lark-super-agent/status');
    assert.equal(answer.status, 404, `调度状态路由返回 HTTP ${answer.status}`);
    return { status: answer.status };
  });

  await check('B6 官方功能路由返回六项明细', async () => {
    const answer = await api('/api/dsh-practical-tools/official-features');
    assert.equal(answer.status, 200, `官方功能路由返回 HTTP ${answer.status}`);
    assert.equal(answer.body?.ok, true, '官方功能路由应回答 ok:true');
    assert.equal(typeof answer.body?.writable, 'boolean', '官方功能路由缺少 writable');
    assert(Array.isArray(answer.body?.features), '官方功能路由缺少 features 列表');
    assert.equal(answer.body.features.length, 6, '官方功能明细数量不为 6');
    return {
      writable: answer.body.writable,
      features: answer.body.features.length,
    };
  });

  await check('B7 压缩参数配置路由返回可用状态', async () => {
    const answer = await api('/api/dsh-practical-tools/compaction-config');
    assert.equal(answer.status, 200, `压缩参数配置路由返回 HTTP ${answer.status}`);
    assert.equal(answer.body?.ok, true, '压缩参数配置路由应回答 ok:true');
    assert.equal(answer.body?.available, true, '压缩参数配置路由应报告 available:true');
    assert.equal(typeof answer.body?.config?.thresholdRatio, 'number', '缺少 thresholdRatio');
    assert.equal(typeof answer.body?.config?.retainRatio, 'number', '缺少 retainRatio');
    return {
      available: answer.body.available,
      writable: answer.body.writable,
      thresholdRatio: answer.body.config.thresholdRatio,
      retainRatio: answer.body.config.retainRatio,
    };
  });

  await check('B8 已移除的 Worktree 配置路由返回 404 且官方配置页仅含两区块', async () => {
    const answer = await api('/api/dsh-practical-tools/worktree-config');
    assert.equal(answer.status, 404, `worktree-config 路由应返回 404，实际 ${answer.status}`);
    // B8 执行前当前停留在Agent优化子页，点面包屑返回插件包明细页再进入官方插件配置。
    const back = page.getByRole('button', { name: 'DSH 实用工具组合包' }).first();
    if (await back.isVisible().catch(() => false)) {
      await back.click();
    } else {
      await page.getByRole('button', { name: '插件', exact: true }).click();
      const bundle = page.getByRole('button', { name: 'DSH 实用工具组合包', exact: true }).first();
      await bundle.waitFor({ state: 'visible', timeout: 20000 });
      await bundle.click();
    }
    const officialBtn = page.getByRole('button', { name: '配置 官方插件配置' });
    await officialBtn.waitFor({ state: 'visible', timeout: 20000 });
    await officialBtn.click();
    const officialPage = page.locator('[data-official-plugin-config-page="true"]');
    await officialPage.waitFor({ state: 'visible', timeout: 20000 });
    assert.equal(
      await page.locator('[data-compaction-config-panel="true"]').count(),
      1,
      '官方插件配置页缺少上下文压缩配置区块',
    );
    assert.equal(
      await page.locator('[data-official-features-panel="true"]').count(),
      1,
      '官方插件配置页缺少关闭的插件配置区块',
    );
    assert.equal(
      await page.locator('[data-worktree-config-panel]').count(),
      0,
      '官方插件配置页仍存在 Worktree 配置区块',
    );
    await page.screenshot({ path: join(shots, 'b8-official-config.png'), fullPage: true });
    return { worktreeStatus: answer.status, sections: 2 };
  });

  await check('B9 侧栏文件增强基于 WorkspaceFileScope.roots 解析并保护根目录', async () => {
    const closeBtn = page.getByRole('button', { name: '关闭', exact: true }).first();
    if (await closeBtn.isVisible().catch(() => false)) await closeBtn.click();
    const sid = await page
      .locator('[data-sidebar-right-session]')
      .first()
      .getAttribute('data-sidebar-right-session')
      .catch(() => null);
    const sessionId = sid && sid.trim() ? sid.trim() : undefined;
    assert(sessionId, '缺少当前会话 id 以验证 WorkspaceFileScope.roots');

    const readRes = await api(
      `/api/dsh-practical-tools/sidebar-file-tools/file?sessionId=${encodeURIComponent(sessionId)}&path=${encodeURIComponent('README.md')}`,
    );
    assert.equal(readRes.status, 200, `相对路径读取失败：HTTP ${readRes.status}`);
    assert.equal(readRes.body?.ok, true, '相对路径读取应返回 ok:true');

    // 验证侧栏文本文件写入遵循 DSH 0.4.1 FsWriteOptions（带版本守卫写入、409 冲突与强制覆盖还原）
    const helloRead = await api(
      `/api/dsh-practical-tools/sidebar-file-tools/file?sessionId=${encodeURIComponent(sessionId)}&path=${encodeURIComponent('notes/hello.txt')}`,
    );
    assert.equal(helloRead.status, 200, `读取 notes/hello.txt 失败：HTTP ${helloRead.status}`);
    const origText = String(helloRead.body?.text ?? '');
    const origVersion = String(helloRead.body?.version ?? '');
    assert(origVersion !== '', '读取 notes/hello.txt 缺少 version');

    const guardedWrite = await api('/api/dsh-practical-tools/sidebar-file-tools/file', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        path: 'notes/hello.txt',
        content: `${origText}rdt-saved\n`,
        expectedVersion: origVersion,
      }),
    });
    assert.equal(
      guardedWrite.status,
      200,
      `带版本保存 notes/hello.txt 失败：HTTP ${guardedWrite.status} ${JSON.stringify(guardedWrite.body)}`,
    );
    assert.equal(guardedWrite.body?.ok, true, '带版本保存应返回 ok:true');

    const staleWrite = await api('/api/dsh-practical-tools/sidebar-file-tools/file', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        path: 'notes/hello.txt',
        content: 'stale\n',
        expectedVersion: origVersion,
      }),
    });
    assert.equal(staleWrite.status, 409, `过期版本应返回 409，实际 ${staleWrite.status}`);
    assert.equal(staleWrite.body?.error, 'conflict', '过期版本错误码应为 conflict');

    const restoreWrite = await api('/api/dsh-practical-tools/sidebar-file-tools/file', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        path: 'notes/hello.txt',
        content: origText,
        expectedVersion: origVersion,
        force: true,
      }),
    });
    assert.equal(restoreWrite.status, 200, `强制覆盖还原失败：HTTP ${restoreWrite.status}`);
    assert.equal(restoreWrite.body?.ok, true, '强制覆盖还原应返回 ok:true');

    const resolveRes = await api('/api/dsh-practical-tools/sidebar-file-tools/ops/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId, input: 'README.md' }),
    });
    assert.equal(resolveRes.status, 200, `ops/resolve 返回 HTTP ${resolveRes.status}`);
    assert.equal(resolveRes.body?.insideWorkspace, true, 'README.md 应识别为工作区内');
    const wsRoot = resolveRes.body?.workspaceRoot;
    assert.equal(typeof wsRoot, 'string', 'ops/resolve 缺少 workspaceRoot');

    const delRoot = await api('/api/dsh-practical-tools/sidebar-file-tools/ops/delete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId, path: wsRoot }),
    });
    assert.equal(delRoot.body?.ok, false, '根目录删除必须拒绝');
    assert.equal(
      delRoot.body?.error,
      'workspace-root-protected',
      `根目录删除应返回 workspace-root-protected，实际 ${delRoot.body?.error}`,
    );

    const renRoot = await api('/api/dsh-practical-tools/sidebar-file-tools/ops/rename', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId, path: wsRoot, newName: 'renamed-ws' }),
    });
    assert.equal(renRoot.body?.ok, false, '根目录重命名必须拒绝');
    assert.equal(
      renRoot.body?.error,
      'workspace-root-protected',
      `根目录重命名应返回 workspace-root-protected，实际 ${renRoot.body?.error}`,
    );

    return { sessionId, workspaceRoot: wsRoot };
  });

  await check('B10 清理会话按钮归档并清理空闲非保护会话', async () => {
    const errsBefore = consoleErrors.length;
    await sweepButton.click();
    const menu = page.locator('[role="menu"][aria-label="清理会话"]');
    await menu.waitFor({ state: 'visible', timeout: 10000 });
    const countText = await menu.innerText();
    const runBtn = menu.getByRole('menuitem');
    const disabled = await runBtn.isDisabled();
    assert.equal(disabled, false, `当前应存在前面用例生成的未置顶空闲会话可供清理：${countText}`);
    const startedAt = Date.now();
    await runBtn.click();
    await menu
      .getByRole('menuitem', { name: '再点一次确认' })
      .waitFor({ state: 'visible', timeout: 5000 });
    await runBtn.click();
    await page.waitForFunction(
      () => {
        const menuEl = document.querySelector('[role="menu"][aria-label="清理会话"]');
        const btn = menuEl?.querySelector('[role="menuitem"]');
        if (!menuEl || !btn || btn.textContent?.trim() === '清理中…') return false;
        const blocks = Array.from(menuEl.children).map((el) => el.textContent?.trim() ?? '');
        return blocks.some(
          (text) =>
            !text.includes('未置顶') &&
            (/已归档\s+\d+\s+个/.test(text) ||
              /已删除\s+\d+\s+个/.test(text) ||
              /\d+\s+个将在重启后删除/.test(text)),
        );
      },
      null,
      { timeout: 15000 },
    );
    const elapsedMs = Date.now() - startedAt;
    const resultText = await menu.innerText();
    assert(!resultText.includes('清理中…'), `B10 等待完成时按钮仍处于清理中：${resultText}`);
    assert.equal(
      consoleErrors.length,
      errsBefore,
      `B10 期间控制台新增了 ${consoleErrors.length - errsBefore} 条 error：${consoleErrors[errsBefore] ?? ''}`,
    );
    return { elapsedMs, resultText: resultText.replace(/\s+/g, ' ').trim() };
  });

  await check('E12 创建展示搜索工具功能的会话', async () => {
    const errsBefore = consoleErrors.length;
    await page.keyboard.press('Escape');
    const external = join(dirname(WORKSPACE), 'external-repo');
    assert(existsSync(join(external, 'src', 'client', 'a.ts')), 'E10 创建的外部参考仓库不存在');
    const calls = [
      { name: 'glob', args: { path: external, pattern: 'src/client/*.ts' } },
      { name: 'glob', args: { path: join(external, 'src'), pattern: 'client/**/*.ts' } },
      { name: 'grep', args: { path: external, include: 'src/client/*.ts', pattern: 'needle' } },
      { name: 'glob', args: { path: join(external, 'node_modules'), pattern: 'pkg/**' } },
      { name: 'grep', args: { path: join(external, 'node_modules'), pattern: 'needle' } },
      { name: 'glob', args: { path: join(external, 'libs'), pattern: '**/*.ts' } },
      { name: 'grep', args: { path: join(external, 'libs'), pattern: 'needle' } },
      {
        name: 'glob',
        args: { path: join(external, 'vendor', 'third-party'), pattern: '**/*.js' },
      },
      {
        name: 'grep',
        args: { path: join(external, 'vendor', 'third-party'), pattern: 'needle' },
      },
    ];
    writeFileSync(join(root, 'tool-calls.json'), JSON.stringify(calls));
    const prompt =
      '演示更好的 grep 与 glob：在工作区外的参考仓库里按 path 相对匹配查找客户端文件、符号链接目录（node_modules 与 libs）及被 .gitignore 忽略目录（vendor/third-party），并搜索其中的内容。';
    await selectWorkspaceDraft();
    await selectPreset('标准模式');
    await submitPrompt(prompt);
    await page
      .getByText('mock：搜索演示完成', { exact: false })
      .waitFor({ state: 'visible', timeout: 60000 });

    const { resultOf } = readToolResults(`rdt-call-${calls.length - 1}`);
    assert(resultOf('rdt-call-0').includes('a.ts'), 'glob 未按路径返回客户端文件');
    assert(resultOf('rdt-call-1').includes('b.ts'), 'glob 未递归匹配子目录');
    assert(resultOf('rdt-call-2').includes('Found 1 match'), 'grep 未按 include 筛选');
    assert(
      resultOf('rdt-call-3').includes(join('node_modules', 'pkg', 'lib', 'x.ts')),
      'glob 未搜索 node_modules 符号链接包目录',
    );
    assert(
      resultOf('rdt-call-4').includes(join('node_modules', 'pkg', 'dist', 'built.js')) &&
        resultOf('rdt-call-4').includes(join('node_modules', '@scope', 'sub', 'dist', 'entry.js')),
      'grep 未搜索 node_modules 符号链接包目录及 dist 产物',
    );
    assert(
      resultOf('rdt-call-5').includes(join('libs', 'shared', 'helper.ts')),
      'glob 未搜索非 node_modules 符号链接目录 libs',
    );
    assert(
      resultOf('rdt-call-6').includes(join('libs', 'shared', 'helper.ts')),
      'grep 未搜索非 node_modules 符号链接目录 libs',
    );
    assert(
      resultOf('rdt-call-7').includes(join('vendor', 'third-party', 'dist', 'v.js')),
      'glob 未搜索被 .gitignore 忽略的 vendor/third-party 目录',
    );
    assert(
      resultOf('rdt-call-8').includes(join('vendor', 'third-party', 'dist', 'v.js')),
      'grep 未搜索被 .gitignore 忽略的 vendor/third-party 目录及 dist 子目录',
    );

    const sessionKey = await page.evaluate(() => {
      const row =
        document.querySelector(
          '[data-row-key^="session:"][aria-current="true"], [data-row-key^="session:"][data-active="true"]',
        ) ?? document.querySelector('[data-row-key^="session:"]');
      return row?.getAttribute('data-row-key') ?? '';
    });
    assert(sessionKey !== '', '未找到展示会话的侧栏条目');
    const sessionId = sessionKey.replace(/^session:/, '');
    const otherIds = await page.evaluate((keep) => {
      return [...document.querySelectorAll('[data-row-key^="session:"]')]
        .map((row) => row.getAttribute('data-row-key') ?? '')
        .map((key) => key.replace(/^session:/, ''))
        .filter((id) => id !== '' && id !== keep);
    }, sessionId);
    if (otherIds.length > 0) {
      const answer = await api('/api/dsh-practical-tools/sweep', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ids: otherIds, keepIds: [sessionId] }),
      });
      assert.equal(answer.status, 200, `清理其余会话返回 HTTP ${answer.status}`);
      await page.waitForTimeout(600);
    }
    await page.screenshot({ path: join(shots, 'e12-showcase.png'), fullPage: true });
    assert.equal(
      consoleErrors.length,
      errsBefore,
      `E12 期间控制台新增了 ${consoleErrors.length - errsBefore} 条 error：${consoleErrors[errsBefore] ?? ''}`,
    );
    showcase = { sessionKey, prompt };
    return { calls: calls.length, sessionKey };
  });

  await check('C9 对话目录路径链接打开目录浏览并保持文件链接行为', async () => {
    const errsBefore = consoleErrors.length;
    const dirPath = toSlashPath(join(WORKSPACE, 'src'));
    const filePath = toSlashPath(join(WORKSPACE, 'src', 'sample.ts'));
    const closeRightPanel = async () => {
      if ((await page.locator('[data-sidebar-right-panel][data-sidebar-right-open]').count()) > 0) {
        await page.locator('[data-sidebar-right-toggle]').first().click();
        await page.waitForFunction(
          () =>
            document.querySelector('[data-sidebar-right-panel][data-sidebar-right-open]') === null,
          undefined,
          { timeout: 10000 },
        );
      }
    };
    const reloaded = await page.goto(url, { waitUntil: 'domcontentloaded' });
    if (reloaded?.status() !== 200)
      throw new Error(`重新打开 GUI 失败：HTTP ${reloaded?.status()}`);
    await page.waitForTimeout(2500);
    await dismissWelcome(page);
    await selectWorkspaceDraft();
    await selectPreset('标准模式');
    await submitPrompt(formatMockText(`[${dirPath}](${dirPath})`));

    await closeRightPanel();
    const dirLink = page.getByRole('button', { name: dirPath, exact: true }).last();
    await dirLink.waitFor({ state: 'visible', timeout: 30000 });
    await dirLink.click();
    const dirPage = page.locator('[data-dsh-sft-dir-page]').last();
    await dirPage.waitFor({ state: 'visible', timeout: 15000 });
    const dirRoot = (await dirPage.getAttribute('data-dsh-sft-dir-root')) ?? '';
    assert.equal(
      dirRoot.replaceAll('\\', '/').toLowerCase(),
      dirPath.toLowerCase(),
      `目录路径链接打开的根目录不符：${dirRoot}`,
    );

    const tabsBefore = await page.locator('[data-sidebar-right-panel] [role="tab"]').count();
    await closeRightPanel();
    await dirLink.click();
    await dirPage.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(600);
    assert.equal(
      await page.locator('[data-dsh-sft-dir-page]').count(),
      1,
      '重复点击同一目录链接产生了重复目录浏览 Tab',
    );
    assert.equal(
      await page.locator('[data-sidebar-right-panel] [role="tab"]').count(),
      tabsBefore,
      '重复点击同一目录链接改变了侧栏 Tab 数量',
    );

    await closeRightPanel();
    await submitPrompt(formatMockText(`[${filePath}](${filePath})`));
    await closeRightPanel();
    const fileLink = page.getByRole('button', { name: filePath, exact: true }).last();
    await fileLink.waitFor({ state: 'visible', timeout: 30000 });
    await fileLink.click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-sidebar-right-panel] [role="tab"][aria-selected="true"]')
          ?.textContent?.includes('sample.ts') ?? false,
      undefined,
      { timeout: 15000 },
    );
    assert.equal(await activeRightTab(page), 'sample.ts', '文件路径链接未按文件预览打开');
    assert(
      (await page.locator('[data-textpreview-url]').count()) > 0,
      '文件路径链接缺少文本预览容器',
    );
    const sessionKey = await page.evaluate(() => {
      const row =
        document.querySelector(
          '[data-row-key^="session:"][aria-current="true"], [data-row-key^="session:"][data-active="true"]',
        ) ?? document.querySelector('[data-row-key^="session:"]');
      return row?.getAttribute('data-row-key') ?? '';
    });
    assert(sessionKey !== '', '未找到 C9 目录链接验证会话的侧栏条目');
    await page.screenshot({ path: join(shots, 'c9-dir-link.png'), fullPage: true });
    assert.equal(
      consoleErrors.length,
      errsBefore,
      `C9 期间控制台新增了 ${consoleErrors.length - errsBefore} 条 error：${consoleErrors[errsBefore] ?? ''}`,
    );
    dirLinkShowcase = { sessionKey, dirPath, filePath };
    return { sessionKey, dirRoot, tabsBefore, fileTab: await activeRightTab(page) };
  });
} catch (err) {
  console.error(err);
  const msg = err instanceof Error ? (err.stack ?? err.message) : String(err);
  results.push({ label: 'FATAL', status: 'FAIL', error: msg });
} finally {
  writeFileSync(join(root, 'browser-results.json'), JSON.stringify(results, null, 2));
  writeReport();
  await context.close();
  await browser.close();
}

const fail = results.filter((r) => r.status === 'FAIL').length;
console.log('RDT_BROWSER_DONE', JSON.stringify({ pass: results.length - fail, fail }));
process.exit(fail ? 1 : 0);
