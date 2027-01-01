// 真机测试共享宿主运行时与会话操作库：封装 runProfile 启动、会话创建、对话回合、事件读取、热更新配置与产物对齐校验。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  assertIsolationInvariants,
  type RealDeviceTestState,
  readWorkspaceCatalog,
  resolveLockedDshVersion,
} from './rdt-lib.ts';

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
    tools: { get(name: string): { description?: string } | undefined };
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
  tools?: { name?: string; description?: string }[];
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
  readonly handles: Array<{ agent: HostAgent; dispose(): Promise<void> }>;
  disposeSessions(): Promise<void>;
  shutdown(code: number): Promise<void>;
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
    handles,
    disposeSessions,
    async shutdown(code: number): Promise<void> {
      await disposeSessions();
      await runtime.shutdown.shutdown(code);
    },
  };
}

/** 在隔离宿主中创建并登记一个绑定到测试工作区的会话。 */
export async function createSession(
  handle: IsolatedRuntimeHandle,
  options: {
    readonly sessionId: string;
    readonly cwd?: string;
    readonly provider?: string;
    readonly model?: string;
    readonly preset?: string;
    readonly extraAgentOptions?: Record<string, unknown>;
  },
): Promise<HostAgent> {
  const created = await handle.ctx.agents.create({
    sessionId: options.sessionId,
    meta: { cwd: options.cwd ?? handle.state.workspace },
    ...(options.preset ? { preset: options.preset } : {}),
    agentOptions: {
      provider: options.provider ?? 'mock',
      model: options.model ?? 'mock-model',
      ...(options.extraAgentOptions ?? {}),
    },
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

/** 校验隔离宿主版本、插件激活状态以及已安装 dist/index.mjs 哈希与仓库包完全一致（通用 A1 校验）。 */
export async function assertPluginDistAligned(
  handle: IsolatedRuntimeHandle,
  options?: { readonly pluginName?: string; readonly pkgDir?: string },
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
  assert.equal(entry.fiber.state, 2, '插件未激活');

  const providers = await handle.ctx.llm.listProviders();
  assert(
    providers.some((p) => p.id === 'mock'),
    'provider 列表缺少 mock',
  );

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
