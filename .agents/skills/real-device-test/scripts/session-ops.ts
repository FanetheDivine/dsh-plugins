// 真机测试共享宿主运行时与会话操作库：封装 runProfile 启动、指定预设会话创建、工具与多步回合编排、事件读取、热更新配置与产物对齐校验。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  formatMockError,
  formatMockStep,
  formatMockText,
  formatMockToolCall,
  formatMockTurn,
  type MockStepInput,
  type MockToolCallInput,
} from './mock-directive.ts';
import {
  assertIsolationInvariants,
  type RealDeviceTestState,
  readRdtState,
  readWorkspaceCatalog,
  resolveLockedDshVersion,
  resolveStateTarget,
} from './rdt-lib.ts';

export {
  formatMockError,
  formatMockStep,
  formatMockText,
  formatMockToolCall,
  formatMockTurn,
  type MockStepInput,
  type MockToolCallInput,
};

/** 激活态与失败态 Fiber 状态码。 */
export const FIBER_ACTIVE = 2;
export const FIBER_FAILED = 3;

/** 消息内容块最小结构。 */
export interface HostContentBlock {
  type?: string;
  text?: string;
  name?: string;
  content?: readonly HostContentBlock[];
}

/** 消息最小结构。 */
export interface HostMessage {
  role?: string;
  content?: readonly HostContentBlock[];
}

/** 会话事件最小结构。 */
export interface HostSessionEvent {
  type: string;
  seq?: number;
  data?: { message?: HostMessage; [key: string]: unknown };
}

/** 宿主 Agent 句柄最小类型描述。 */
export interface HostAgent {
  id: string;
  session: {
    id: string;
    snapshotEvents?: () => HostSessionEvent[];
    events?: HostSessionEvent[];
  };
  followup(msg: unknown): void;
  whenIdle(): Promise<void>;
}

/** 宿主 agentPresets 服务最小类型描述。 */
export interface HostAgentPresetsService {
  resolve(id: string): Promise<{ id: string }>;
  mount(agentCtx: unknown, presetId: string): Promise<void>;
  list?(): Promise<readonly { id: string; name?: string; broken?: string }[]>;
}

/** 插件 Loader 条目最小类型描述。 */
export interface HostLoaderEntry {
  options: { name: string; [key: string]: unknown };
  fiber: { state: number; uid?: string };
  update(patch: { config: Record<string, unknown> }): Promise<void>;
}

/** 隔离宿主运行时句柄最小类型描述。 */
export interface HostRuntime {
  ctx: {
    get(key: string): unknown;
    loader: {
      entries(): Iterable<HostLoaderEntry>;
      await(): Promise<void>;
    };
    llm: { listProviders(): Promise<{ id: string }[]> };
    tools: { get(name: string): { description?: string; parameters?: unknown } | undefined };
    agents: {
      create(
        opts: Record<string, unknown>,
      ): Promise<{ agent: HostAgent; dispose(): Promise<void> }>;
    };
  };
  shutdown: { shutdown(code: number): Promise<void> };
}

/** Mock Provider 记录的请求快照。 */
export interface MockCallRecord {
  provider?: string;
  model?: string;
  tools?: { name?: string; description?: string; parameters?: unknown }[];
  messages?: HostMessage[];
  [key: string]: unknown;
}

/** 隔离运行时会话操作句柄。 */
export interface IsolatedRuntimeHandle {
  readonly state: RealDeviceTestState;
  readonly stateFile: string;
  readonly runtime: HostRuntime;
  readonly ctx: HostRuntime['ctx'];
  readonly adapter: { calls: MockCallRecord[] } | undefined;
  readonly createUserMessage: (input: Record<string, unknown>) => unknown;
  readonly installModelSelection: ((agentCtx: unknown) => void) | undefined;
  readonly handles: Array<{ agent: HostAgent; dispose(): Promise<void> }>;
  disposeSessions(): Promise<void>;
  shutdown(code: number): Promise<void>;
}

/** 解析后的 CLI 参数与隔离状态。 */
export interface ParsedRdtCliTarget {
  readonly stateFile: string;
  readonly state: RealDeviceTestState;
  readonly profileOpt?: string;
  readonly stateOpt?: string;
}

/** 单条用例执行结果。 */
export interface RdtCaseResult {
  readonly label: string;
  readonly status: 'PASS' | 'FAIL' | 'SKIP';
  readonly detail?: unknown;
  readonly error?: string;
  readonly reason?: string;
}

/** 解析 `--profile` / `--state` / `-h` 参数并读取并校验隔离状态。 */
export function parseRdtCliArgs(argv: readonly string[], helpText: string): ParsedRdtCliTarget {
  let stateOpt: string | undefined;
  let profileOpt: string | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg === '--state') {
      const value = argv[i + 1];
      if (!value?.trim()) {
        process.stderr.write('错误：--state 需要参数\n');
        process.exit(1);
      }
      stateOpt = value;
      i += 1;
    } else if (arg === '--profile') {
      const value = argv[i + 1];
      if (!value?.trim()) {
        process.stderr.write('错误：--profile 需要参数\n');
        process.exit(1);
      }
      profileOpt = value;
      i += 1;
    } else if (arg === '-h' || arg === '--help') {
      process.stdout.write(`${helpText}\n`);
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
  return {
    stateFile,
    state,
    ...(profileOpt ? { profileOpt } : {}),
    ...(stateOpt ? { stateOpt } : {}),
  };
}

/** 创建统一的真机用例执行器与结果落盘器。 */
export function createRdtTestRunner(
  rootDir: string,
  fileName = 'results.json',
): {
  readonly results: RdtCaseResult[];
  check(label: string, fn: () => Promise<unknown>): Promise<boolean>;
  recordFatal(err: unknown): void;
  writeResults(): { pass: number; fail: number; skip: number };
} {
  const results: RdtCaseResult[] = [];
  return {
    results,
    async check(label: string, fn: () => Promise<unknown>): Promise<boolean> {
      try {
        const detail = await fn();
        results.push({ label, status: 'PASS', detail });
        console.log('PASS', label, JSON.stringify(detail ?? {}));
        return true;
      } catch (err) {
        const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
        results.push({ label, status: 'FAIL', error: message });
        console.error('FAIL', label, message);
        return false;
      }
    },
    recordFatal(err: unknown): void {
      const stack = err instanceof Error ? (err.stack ?? err.message) : String(err);
      writeFileSync(path.join(rootDir, 'fatal.txt'), stack, 'utf8');
      results.push({ label: 'FATAL', status: 'FAIL', error: stack });
    },
    writeResults(): { pass: number; fail: number; skip: number } {
      writeFileSync(path.join(rootDir, fileName), JSON.stringify(results, null, 2), 'utf8');
      const fail = results.filter((r) => r.status === 'FAIL').length;
      const skip = results.filter((r) => r.status === 'SKIP').length;
      const pass = results.length - fail - skip;
      return { pass, fail, skip };
    },
  };
}

/** 提取消息内容块中的全部纯文本。 */
export function extractBlockTexts(content: readonly HostContentBlock[] | undefined): string[] {
  return (content ?? []).flatMap((b) =>
    b.type === 'text'
      ? [b.text ?? '']
      : b.type === 'tool-result'
        ? extractBlockTexts(b.content)
        : [],
  );
}

/** 将消息列表拼接为纯文本。 */
export function plainMessageText(messages: readonly (HostMessage | null | undefined)[]): string {
  return messages
    .filter((m): m is HostMessage => Boolean(m))
    .flatMap((m) => extractBlockTexts(m.content))
    .join('\n');
}

/** 从宿主 lib 目录加载导出的 runProfile 入口。 */
export async function loadRunProfile(
  libDir: string,
): Promise<{ runProfile: (opts: Record<string, unknown>) => Promise<HostRuntime> }> {
  const files = readdirSync(libDir)
    .filter((f) => /^profile-boot.*\.js$/.test(f))
    .sort((a, b) => a.length - b.length);
  for (const f of files) {
    const mod = (await import(pathToFileURL(path.join(libDir, f)).href)) as {
      runProfile?: (opts: Record<string, unknown>) => Promise<HostRuntime>;
    };
    if (typeof mod.runProfile === 'function') {
      return { runProfile: mod.runProfile };
    }
  }
  throw new Error(`${libDir} 中找不到 runProfile`);
}

/** 启动隔离宿主运行时并返回可复用的会话与插件操作句柄。 */
export async function bootIsolatedRuntime(
  state: RealDeviceTestState,
  stateFile: string,
  options?: { readonly cleanPrevious?: boolean; readonly extraArgs?: readonly string[] },
): Promise<IsolatedRuntimeHandle> {
  assertIsolationInvariants({
    dshHome: state.dshHome,
    repo: state.repo,
    workspace: state.workspace,
    hostCache: state.hostCache,
    primaryRepo: state.primaryRepo,
  });

  if (state.extraEnv) {
    for (const [k, v] of Object.entries(state.extraEnv)) {
      if (process.env[k] === undefined) process.env[k] = v;
    }
  }
  process.env.DSH_HOME = state.dshHome;
  process.env.RDT_DSH_PKG = state.dshPkg;
  process.env.RDT_PROFILE = state.profile;
  process.env.RDT_PROFILE_DIR = state.profileDir;
  process.env.RDT_STATE_FILE = stateFile;
  process.env.DSH_PROFILE = state.profile;
  process.env.DSH_PROFILE_DIR = state.profileDir;
  process.env.DSH_TELEMETRY_DISABLED = '1';

  if (options?.cleanPrevious !== false) {
    for (const f of ['test-sessions', 'requests.jsonl', 'results.json', 'fatal.txt']) {
      rmSync(path.join(state.profileDir, f), { recursive: true, force: true });
    }
  }

  const req = createRequire(state.dshPkg);
  const { createUserMessage } = (await import(
    pathToFileURL(req.resolve('@deepseek-ai/dsh-llm')).href
  )) as { createUserMessage: (input: Record<string, unknown>) => unknown };
  let installModelSelection: ((agentCtx: unknown) => void) | undefined;
  try {
    const agentMod = (await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-agent')).href)) as {
      installModelSelection?: (agentCtx: unknown) => void;
    };
    if (typeof agentMod.installModelSelection === 'function') {
      installModelSelection = agentMod.installModelSelection;
    }
  } catch {
    // 兼容不含独立 installModelSelection 导出的旧版宿主
  }
  const { createLaunchEnvironmentSnapshot } = (await import(
    pathToFileURL(req.resolve('@deepseek-ai/dsh-launch-environment')).href
  )) as {
    createLaunchEnvironmentSnapshot: (
      sources: { source: string; values: NodeJS.ProcessEnv }[],
    ) => unknown;
  };
  const { runProfile } = await loadRunProfile(path.join(path.dirname(state.dshPkg), 'lib'));

  process.chdir(state.profileDir);
  const runtime = await runProfile({
    profile: state.profile,
    environment: createLaunchEnvironmentSnapshot([{ source: 'process', values: process.env }]),
    patchFiles: [],
    args: ['--no-open', '--port', '0', ...(options?.extraArgs ?? [])],
  });

  const handles: Array<{ agent: HostAgent; dispose(): Promise<void> }> = [];
  const disposeSessions = async (): Promise<void> => {
    for (const h of handles.splice(0).reverse()) {
      try {
        await h.dispose();
      } catch {
        // 忽略清理异常
      }
    }
  };

  return {
    state,
    stateFile,
    runtime,
    ctx: runtime.ctx,
    adapter: runtime.ctx.get('rdtMock') as { calls: MockCallRecord[] } | undefined,
    createUserMessage,
    installModelSelection,
    handles,
    disposeSessions,
    async shutdown(code: number): Promise<void> {
      await disposeSessions();
      await runtime.shutdown.shutdown(code);
    },
  };
}

/**
 * 在隔离宿主中创建并登记一个绑定到测试工作区的会话。
 * 传入 `preset`（如 `'standard'`、`'ptc'`、`'lite'`）时自动经 `agentPresets.resolve/mount` 挂载目标预设。
 */
export async function createSession(
  handle: IsolatedRuntimeHandle,
  options: {
    readonly sessionId: string;
    readonly cwd?: string;
    readonly provider?: string;
    readonly model?: string;
    readonly preset?: string;
    readonly extraMeta?: Record<string, unknown>;
    readonly extraAgentOptions?: Record<string, unknown>;
    readonly setup?: (agentCtx: unknown) => Promise<void> | void;
  },
): Promise<HostAgent> {
  let presetSetup: ((agentCtx: unknown) => Promise<void>) | undefined;
  if (options.preset) {
    const presets = handle.ctx.get('agentPresets') as HostAgentPresetsService | undefined;
    if (!presets) {
      throw new Error(
        `宿主缺少 agentPresets 服务，无法挂载预设 ${options.preset}；请确认隔离宿主版本`,
      );
    }
    const resolved = await presets.resolve(options.preset);
    presetSetup = async (agentCtx: unknown): Promise<void> => {
      handle.installModelSelection?.(agentCtx);
      await presets.mount(agentCtx, resolved.id);
    };
  }

  const combinedSetup =
    presetSetup || options.setup
      ? async (agentCtx: unknown): Promise<void> => {
          if (presetSetup) await presetSetup(agentCtx);
          if (options.setup) await options.setup(agentCtx);
        }
      : undefined;

  const created = await handle.ctx.agents.create({
    sessionId: options.sessionId,
    meta: { cwd: options.cwd ?? handle.state.workspace, ...(options.extraMeta ?? {}) },
    agentOptions: {
      provider: options.provider ?? 'mock',
      model: options.model ?? 'mock-model',
      ...(options.extraAgentOptions ?? {}),
    },
    ...(combinedSetup ? { setup: combinedSetup } : {}),
  });
  handle.handles.push(created);
  return created.agent;
}

/** 向指定会话发送一轮用户消息并等待空闲，返回本轮触发的全部 mock 模型请求并校验无真实模型请求。 */
export async function runTurn(
  handle: IsolatedRuntimeHandle,
  agent: HostAgent,
  text: string,
  timeout = 20_000,
): Promise<MockCallRecord[]> {
  assert(handle.adapter, 'mock provider 未加载');
  const start = handle.adapter.calls.length;
  agent.followup(
    handle.createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      agent.whenIdle(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`TEST_TIMEOUT ${agent.session.id}`)), timeout);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
  const calls = handle.adapter.calls.slice(start);
  assert(
    calls.every((c) => c.provider === 'mock'),
    '出现了发往真实模型的请求',
  );
  return calls;
}

/** 发送单步单工具或并行多工具调用回合。 */
export async function runToolTurn(
  handle: IsolatedRuntimeHandle,
  agent: HostAgent,
  calls: MockToolCallInput | readonly MockToolCallInput[],
  timeout = 20_000,
): Promise<MockCallRecord[]> {
  const list = Array.isArray(calls) ? calls : [calls];
  return runTurn(handle, agent, formatMockStep({ kind: 'tool-calls', calls: list }), timeout);
}

/** 在单个 turn 内连续编排多个 step（每步支持单/多工具并行、定向文本或错误注入）。 */
export async function runStepsTurn(
  handle: IsolatedRuntimeHandle,
  agent: HostAgent,
  steps: readonly MockStepInput[],
  timeout = 20_000,
): Promise<MockCallRecord[]> {
  return runTurn(handle, agent, formatMockTurn(steps), timeout);
}

/** 查找隔离宿主中已加载的目标插件 Loader 条目。 */
export function getPluginEntry(
  handle: IsolatedRuntimeHandle,
  pluginName: string = handle.state.plugin,
): HostLoaderEntry | undefined {
  return [...handle.ctx.loader.entries()].find((entry) => entry.options.name === pluginName);
}

/** 热更新目标插件配置并等待 loader 完成同步。 */
export async function updatePluginConfig(
  handle: IsolatedRuntimeHandle,
  config: Record<string, unknown>,
  pluginName: string = handle.state.plugin,
): Promise<HostLoaderEntry> {
  const entry = getPluginEntry(handle, pluginName);
  assert(entry, `loader 中找不到 ${pluginName}`);
  await entry.update({ config });
  await handle.ctx.loader.await();
  return entry;
}

/** 读取会话完整事件快照。 */
export function readSessionEvents(agent: HostAgent): HostSessionEvent[] {
  return typeof agent.session.snapshotEvents === 'function'
    ? agent.session.snapshotEvents()
    : (agent.session.events ?? []);
}

/** 读取会话内指定类型的事件。 */
export function readTypedEvents(agent: HostAgent, type: string): HostSessionEvent[] {
  return readSessionEvents(agent).filter((e) => e.type === type);
}

/** 读取会话内全部 tool/result 纯文本。 */
export function readToolResults(agent: HostAgent): string[] {
  return readTypedEvents(agent, 'tool/result').map((e) => plainMessageText([e.data?.message]));
}

/** 读取会话内全部 assistant 纯文本回复。 */
export function readAssistantReplies(agent: HostAgent): string[] {
  return readSessionEvents(agent)
    .filter((e) => e.data?.message?.role === 'assistant')
    .map((e) => plainMessageText([e.data?.message]));
}

/** 判断某次模型请求的工具列表中是否包含指定工具。 */
export function callHasTool(call: MockCallRecord | undefined, toolName: string): boolean {
  return (call?.tools ?? []).some((t) => t.name === toolName);
}

/** 校验隔离宿主版本、插件激活状态以及已安装 dist/index.mjs 哈希与仓库包完全一致（通用 A1 校验）。 */
export async function assertPluginDistAligned(
  handle: IsolatedRuntimeHandle,
  options?: { readonly pluginName?: string; readonly pkgDir?: string; readonly mockOnly?: boolean },
): Promise<{ dshVersion: string; version: string; sha: string }> {
  const pluginName = options?.pluginName ?? handle.state.plugin;
  const pkgDir = options?.pkgDir ?? handle.state.pkgDir;
  const catalog = readWorkspaceCatalog(handle.state.repo);
  const pkgManifest = JSON.parse(readFileSync(path.join(pkgDir, 'package.json'), 'utf8')) as Record<
    string,
    unknown
  >;
  const expectedDshVersion = resolveLockedDshVersion(pkgManifest, catalog);
  const actualDshVersion = (
    JSON.parse(readFileSync(handle.state.dshPkg, 'utf8')) as { version?: string }
  ).version;

  assert.equal(actualDshVersion, expectedDshVersion, '隔离宿主版本与插件锁定版本不一致');
  assert(handle.adapter, 'mock provider 未加载');
  const entry = getPluginEntry(handle, pluginName);
  assert(entry, `loader 中找不到 ${pluginName}`);
  assert.equal(entry.fiber.state, FIBER_ACTIVE, '插件未激活');

  const providers = await handle.ctx.llm.listProviders();
  if (options?.mockOnly !== false) {
    assert.deepEqual(
      providers.map((p) => p.id),
      ['mock'],
      '应只启用 mock provider',
    );
  } else {
    assert(
      providers.some((p) => p.id === 'mock'),
      'provider 列表缺少 mock',
    );
  }

  const installed = path.join(handle.state.profileDir, 'node_modules', pluginName);
  const readVersion = (dir: string): string =>
    String(
      (JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as { version?: string })
        .version ?? '',
    );
  const version = readVersion(installed);
  assert.equal(version, readVersion(pkgDir), '加载的版本与仓库包不一致');

  const hash = (f: string): string =>
    createHash('sha256').update(readFileSync(f)).digest('hex').slice(0, 12);
  const sha = hash(path.join(installed, 'dist', 'index.mjs'));
  assert.equal(sha, hash(path.join(pkgDir, 'dist', 'index.mjs')), '加载产物与仓库 dist 不一致');

  return { dshVersion: actualDshVersion ?? '', version, sha };
}
