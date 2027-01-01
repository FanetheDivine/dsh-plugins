#!/usr/bin/env node
// 真机测试后端驱动：读取隔离状态 JSON，在同版本真实宿主中加载 dsh-plugin-lark-bridge 三行与 mock provider 并运行 A1/B1-B8 用例。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  assertIsolationInvariants,
  readRdtState,
  readWorkspaceCatalog,
  resolveLockedDshVersion,
  resolveStateTarget,
} from '../../../.agents/skills/real-device-test/scripts/rdt-lib.ts';

/** 帮助文本。 */
const HELP = [
  '在隔离真实宿主中运行后端真机用例（A1、B1–B8），结果写入 profile 目录的 results.json。',
  '用法: node .agents/skills/real-device-test/scripts/run-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_KEEPALIVE=1 时结束后保留运行时。',
].join('\n');

/** 被测通知工具名。 */
const NOTIFY_TOOL_NAME = 'lark_notify';

/** 隔离工作区固定标识。 */
const WORKSPACE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

/** 消息内容块最小结构。 */
interface ContentBlock {
  type?: string;
  text?: string;
  content?: readonly ContentBlock[];
}

/** 消息最小结构。 */
interface HostMessage {
  role?: string;
  isError?: boolean;
  content?: readonly ContentBlock[];
}

/** 会话事件最小结构。 */
interface SessionEvent {
  type: string;
  data: {
    message?: HostMessage;
    content?: readonly ContentBlock[];
    reason?: { kind?: string };
  };
}

/** 提取消息内容块中的全部文本，包含嵌套 tool-result 文本。 */
function blockTexts(content: readonly ContentBlock[] | undefined): string[] {
  return (content ?? []).flatMap((b) =>
    b.type === 'text' ? [b.text ?? ''] : b.type === 'tool-result' ? blockTexts(b.content) : [],
  );
}

/** 将消息列表拼接为纯文本。 */
function plain(messages: readonly (HostMessage | null | undefined)[]): string {
  return messages
    .filter((m): m is HostMessage => Boolean(m))
    .flatMap((m) => blockTexts(m.content))
    .join('\n');
}

/** 宿主 Agent 最小结构。 */
interface HostAgent {
  id: string;
  session: {
    id: string;
    snapshotEvents?: () => SessionEvent[];
    events?: SessionEvent[];
  };
  followup(msg: unknown): void;
  whenIdle(): Promise<void>;
}

/** Mock adapter 最小结构。 */
interface MockAdapterHandle {
  calls: { provider?: string; tools?: { name?: string }[] }[];
  createHold(key: string): () => void;
  releaseHold(key: string): void;
}

/** Loader 条目最小结构。 */
interface LoaderEntry {
  options: { id?: string; name?: string };
  fiber: { state: number; id?: string };
  update(patch: { config: Record<string, unknown> }): Promise<void>;
}

/** 隔离宿主运行时句柄最小结构。 */
interface HostRuntime {
  ctx: {
    get(key: 'rdtMock'): MockAdapterHandle | undefined;
    get(key: 'agentPresets'): { list(): Promise<{ id: string }[]> } | undefined;
    get(key: 'sessionController'):
      | {
          create(opts: Record<string, unknown>): Promise<{ sessionId: string }>;
          resolveAgent(id: string): Promise<{ error?: unknown; agent?: HostAgent }>;
        }
      | undefined;
    get(key: 'larkSuperAgent'):
      | {
          managedTask(sessionId: string): Promise<unknown>;
        }
      | undefined;
    get(key: 'webServer'):
      | {
          getOrigin(): string;
        }
      | undefined;
    get(key: string): unknown;
    emit(event: string, ...args: unknown[]): void;
    emit(target: unknown, event: string, ...args: unknown[]): void;
    loader: {
      entries(): Iterable<LoaderEntry>;
      await(): Promise<void>;
    };
    llm: { listProviders(): Promise<{ id: string }[]> };
    agents: {
      create(
        opts: Record<string, unknown>,
      ): Promise<{ agent: HostAgent; dispose(): Promise<void> }>;
    };
  };
  shutdown: { shutdown(code: number): Promise<void> };
}

/** 转为 Linux 风格工作区路径。 */
function toLinuxWorkspace(target: string): string {
  const forward = path.resolve(target).replace(/\\+/g, '/').replace(/\/+$/, '');
  const match = /^([A-Za-z]):(\/.*)?$/.exec(forward);
  return match?.[1] ? `/${match[1].toLowerCase()}${match[2] ?? ''}` : forward;
}

/** 从宿主 lib 目录加载导出的 runProfile 入口。 */
async function loadRunProfile(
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

/** 读取会话全部落盘事件，兼容新版 snapshotEvents() 与旧版 events 属性。 */
function readSessionEvents(agent: HostAgent): SessionEvent[] {
  return typeof agent.session.snapshotEvents === 'function'
    ? agent.session.snapshotEvents()
    : (agent.session.events ?? []);
}

/** 运行后端真机测试。 */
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

  // 注入隔离环境变量供宿主及 mock-provider.ts 读取
  process.env.DSH_HOME = state.dshHome;
  process.env.RDT_DSH_PKG = state.dshPkg;
  process.env.RDT_PROFILE = state.profile;
  process.env.RDT_PROFILE_DIR = state.profileDir;
  process.env.RDT_STATE_FILE = stateFile;
  process.env.DSH_PROFILE = state.profile;
  process.env.DSH_PROFILE_DIR = state.profileDir;
  process.env.DSH_TELEMETRY_DISABLED = '1';

  const root = state.profileDir;
  const repoManifest = JSON.parse(
    readFileSync(path.join(state.pkgDir, 'package.json'), 'utf8'),
  ) as Record<string, unknown>;
  const expectedDshVersion = resolveLockedDshVersion(
    repoManifest,
    readWorkspaceCatalog(state.repo),
  );
  const actualDshVersion = (JSON.parse(readFileSync(state.dshPkg, 'utf8')) as { version?: string })
    .version;

  // 清理上一轮残留，固定 sessionId 与落盘状态会冲突
  for (const f of ['test-sessions', 'requests.jsonl', 'results.json', 'fatal.txt']) {
    rmSync(path.join(root, f), { recursive: true, force: true });
  }
  rmSync(path.join(state.dshHome, 'lark-bridge'), { recursive: true, force: true });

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

  process.chdir(root);
  const runtime = await runProfile({
    profile: state.profile,
    environment: createLaunchEnvironmentSnapshot([{ source: 'process', values: process.env }]),
    patchFiles: [],
    args: ['--no-open', '--port', '0'],
  });
  const app = runtime.ctx;
  const adapter = app.get('rdtMock');
  const entries = [...app.loader.entries()];
  const mainEntry = entries.find((e) => e.options.name === state.plugin);
  const superAgentEntry = entries.find(
    (e) => e.options.name === `${state.plugin}/lark-super-agent`,
  );
  const presetEntry = entries.find((e) => e.options.id === 'preset-sa-dispatch');
  const results: { label: string; status: 'PASS' | 'FAIL'; detail?: unknown; error?: string }[] =
    [];
  const handles: { agent: HostAgent; dispose(): Promise<void> }[] = [];

  const FIBER_ACTIVE = 2;
  const FIBER_FAILED = 3;
  const workspaceLinux = toLinuxWorkspace(state.workspace);
  const base = { workspaceRoot: workspaceLinux };

  const config = async (patch: Record<string, unknown> = {}): Promise<void> => {
    assert(mainEntry, `loader 中找不到 ${state.plugin}`);
    await mainEntry.update({ config: { ...base, ...patch } });
    await app.loader.await();
  };

  const create = async (id: string, extra: Record<string, unknown> = {}): Promise<HostAgent> => {
    const h = await app.agents.create({
      sessionId: id,
      meta: { cwd: state.workspace },
      agentOptions: { provider: 'mock', model: 'mock-model' },
      ...extra,
    });
    handles.push(h);
    return h.agent;
  };

  const turn = async (agent: HostAgent, text: string, timeout = 20000) => {
    assert(adapter, 'mock provider 未加载');
    const n = adapter.calls.length;
    agent.followup(
      createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }),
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
    const calls = adapter.calls.slice(n);
    assert(
      calls.every((c) => c.provider === 'mock'),
      '出现了发往真实模型的请求',
    );
    return calls;
  };

  const hasTool = (call: { tools?: { name?: string }[] } | undefined, toolName: string): boolean =>
    (call?.tools ?? []).some((t) => t.name === toolName);
  const toolResults = (agent: HostAgent) =>
    readSessionEvents(agent)
      .filter((e) => e.type === 'tool/result')
      .map((e) => plain([e.data.message]));
  const assistantReplies = (agent: HostAgent) =>
    readSessionEvents(agent)
      .filter((e) => e.data?.message?.role === 'assistant')
      .map((e) => plain([e.data.message]));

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

  try {
    await check('A1 隔离环境、版本对齐、三行装载与仓库 dist 一致', async () => {
      assert.equal(actualDshVersion, expectedDshVersion, '隔离宿主版本与插件锁定版本不一致');
      assert(adapter, 'mock provider 未加载');
      assert(mainEntry, `loader 中找不到 ${state.plugin}`);
      assert(superAgentEntry, `loader 中找不到 ${state.plugin}/lark-super-agent`);
      assert(presetEntry, 'loader 中找不到 preset-sa-dispatch');
      assert.equal(mainEntry.fiber.state, FIBER_ACTIVE, '主行未激活');
      assert.equal(superAgentEntry.fiber.state, FIBER_ACTIVE, '调度服务行未激活');
      assert.equal(presetEntry.fiber.state, FIBER_ACTIVE, '调度预设行未激活');
      assert(app.get('larkBridgeSessions'), '缺少 larkBridgeSessions 服务');
      assert(app.get('larkSuperAgent'), '缺少 larkSuperAgent 服务');
      const providers = await app.llm.listProviders();
      assert(
        providers.some((p) => p.id === 'mock'),
        'provider 列表缺少 mock',
      );
      const installed = path.join(root, 'node_modules', state.plugin);
      const readVersion = (dir: string): string =>
        String(
          (JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as { version?: string })
            .version ?? '',
        );
      assert.equal(readVersion(installed), readVersion(state.pkgDir), '加载的版本与仓库不一致');
      const hash = (f: string): string =>
        createHash('sha256').update(readFileSync(f)).digest('hex').slice(0, 12);
      for (const rel of ['index.mjs', 'lark-super-agent.mjs', 'sa-dispatch.mjs']) {
        assert.equal(
          hash(path.join(installed, 'dist', rel)),
          hash(path.join(state.pkgDir, 'dist', rel)),
          `dist/${rel} 与仓库不一致`,
        );
      }
      return {
        dshVersion: actualDshVersion,
        version: readVersion(installed),
        sha: hash(path.join(installed, 'dist', 'index.mjs')),
      };
    });
    if (results.at(-1)?.status !== 'PASS') throw new Error('装载失败，中止后续用例');

    await check('B1 lark_notify 仅对桥接会话可见', async () => {
      const stateDir = path.join(state.dshHome, 'lark-bridge');
      mkdirSync(stateDir, { recursive: true });
      writeFileSync(
        path.join(stateDir, 'state.json'),
        JSON.stringify({
          sessionId: 'rdt-bridge-session',
          workspaceRoot: workspaceLinux,
          title: '用飞书和DSH对话',
          seen: {},
          updatedAt: new Date().toISOString(),
        }),
        'utf8',
      );
      app.emit('lark-bridge/session-changed');

      const bridgeAgent = await create('rdt-bridge-session');
      const bridgeCalls = await turn(bridgeAgent, 'MOCK_TOOL:lark_notify {"text":"hello"}');
      assert(hasTool(bridgeCalls[0], NOTIFY_TOOL_NAME), '桥接会话首个请求未携带 lark_notify');

      const otherAgent = await create('rdt-other-session');
      const otherCalls = await turn(otherAgent, 'MOCK_TOOL:lark_notify {"text":"off"}');
      assert(
        !otherCalls.some((c) => hasTool(c, NOTIFY_TOOL_NAME)),
        '非桥接会话不应携带 lark_notify',
      );
      return { bridgeRequests: bridgeCalls.length, otherRequests: otherCalls.length };
    });

    await check('B2 热更新不重启与未知配置键恢复', async () => {
      assert(mainEntry, `loader 中找不到 ${state.plugin}`);
      const fiberId = mainEntry.fiber?.id;
      assert(fiberId, '主行未激活');
      await config({
        sessionPreset: 'sa-dispatch',
        sessionProvider: 'mock',
        sessionModel: 'mock-model',
      });
      assert.equal(mainEntry.fiber.state, FIBER_ACTIVE);
      assert.equal(mainEntry.fiber?.id, fiberId, 'volatile 配置不应重新挂载插件');

      let rejected = false;
      try {
        await config({ unknownKey: 1 });
      } catch (err) {
        rejected = true;
        assert.match(String(err), /unknown config key/, `错误信息应指出未知键：${String(err)}`);
      }
      if (!rejected) assert.equal(mainEntry.fiber.state, FIBER_FAILED, '未知键时插件应加载失败');

      await config();
      assert.equal(mainEntry.fiber.state, FIBER_ACTIVE, '恢复配置后主行应重新激活');
      return { fiberId, rejectedAtUpdate: rejected, recovered: true };
    });

    await check('B3 SA-调度会话预设与调度工具加载', async () => {
      const presets = app.get('agentPresets');
      assert(presets, '缺少 agentPresets 服务');
      const roster = await presets.list();
      assert(
        roster.some((entry) => entry.id === 'sa-dispatch'),
        '预设名册缺少 sa-dispatch',
      );
      const controller = app.get('sessionController');
      assert(controller, '缺少 sessionController 服务');
      const created = await controller.create({
        workspaceId: WORKSPACE_ID,
        agentPreset: 'sa-dispatch',
      });
      const resolved = await controller.resolveAgent(created.sessionId);
      assert(!resolved.error && resolved.agent, '无法解析 SA-调度会话 agent');
      const calls = await turn(resolved.agent, 'RDT_DISPATCH_PING');
      assert(hasTool(calls[0], 'task_update'), 'SA-调度会话缺少 task_update');
      assert(hasTool(calls[0], 'workspace_note_set'), 'SA-调度会话缺少 workspace_note_set');
      assert(hasTool(calls[0], 'session_create'), 'SA-调度会话缺少 session_create');
      assert(hasTool(calls[0], 'session_fork'), 'SA-调度会话缺少 session_fork');
      assert(!hasTool(calls[0], 'ask_user'), 'SA-调度会话不应携带 ask_user');
      return { sessionId: created.sessionId, tools: (calls[0]?.tools ?? []).length };
    });

    await check('B5 session_fork 从最末端分叉已完成与运行中会话且不加入任务', async () => {
      const controller = app.get('sessionController');
      const superAgent = app.get('larkSuperAgent');
      assert(controller, '缺少 sessionController 服务');
      assert(superAgent, '缺少 larkSuperAgent 服务');
      assert(adapter, 'mock provider 未加载');

      const dispatch = await controller.create({
        workspaceId: WORKSPACE_ID,
        agentPreset: 'sa-dispatch',
      });
      const dispatchResolved = await controller.resolveAgent(dispatch.sessionId);
      assert(!dispatchResolved.error && dispatchResolved.agent, '无法解析 SA-调度会话 agent');

      const completedSrc = await create('rdt-fork-completed-src');
      await turn(completedSrc, 'RDT_FORK_COMPLETED_SEED');
      await turn(
        dispatchResolved.agent,
        `MOCK_TOOL:session_fork {"session_id":${JSON.stringify(completedSrc.session.id)}}`,
      );
      const completedToolResult = readSessionEvents(dispatchResolved.agent).findLast(
        (e) => e.type === 'tool/result',
      );
      assert(completedToolResult, '缺少已完成会话的 session_fork tool/result');
      assert(!completedToolResult.data.message?.isError, '已完成会话分叉不应失败');
      const completedText = (completedToolResult.data.message?.content ?? [])
        .map((b) => b.text ?? '')
        .join('');
      const completedMatch = /^forked session (\S+) from (\S+)$/.exec(completedText);
      assert(completedMatch?.[1], `已完成会话分叉返回格式异常: ${completedText}`);
      const completedForkId = completedMatch[1];
      assert.equal(
        await superAgent.managedTask(completedForkId),
        undefined,
        '被 fork 会话不得自动加入任务',
      );
      const forkedCompleted = await controller.resolveAgent(completedForkId);
      assert(!forkedCompleted.error && forkedCompleted.agent, '无法解析已完成分支会话');

      const runningSrc = await create('rdt-fork-running-src');
      const holdKey = 'fork-running-1';
      adapter.createHold(holdKey);
      runningSrc.followup(
        createUserMessage({
          content: [{ type: 'text', text: `HOLD_CASE:${holdKey}` }],
          source: { kind: 'user' },
        }),
      );
      const runningPromise = runningSrc.whenIdle();
      for (let i = 0; i < 40; i += 1) {
        if (readSessionEvents(runningSrc).some((e) => e.type === 'turn/start')) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      assert(
        readSessionEvents(runningSrc).some((e) => e.type === 'turn/start'),
        '运行中源会话未开始轮次',
      );

      const releaseHold = (): void => adapter.releaseHold(holdKey);
      try {
        await turn(
          dispatchResolved.agent,
          `MOCK_TOOL:session_fork {"session_id":${JSON.stringify(runningSrc.session.id)}}`,
        );
        const runningToolResult = readSessionEvents(dispatchResolved.agent).findLast(
          (e) => e.type === 'tool/result',
        );
        assert(runningToolResult, '缺少运行中会话的 session_fork tool/result');
        assert(!runningToolResult.data.message?.isError, '运行中会话分叉不应失败');
        const runningText = (runningToolResult.data.message?.content ?? [])
          .map((b) => b.text ?? '')
          .join('');
        const runningMatch = /^forked session (\S+) from (\S+)$/.exec(runningText);
        assert(runningMatch?.[1], `运行中会话分叉返回格式异常: ${runningText}`);
        const runningForkId = runningMatch[1];
        assert.equal(
          await superAgent.managedTask(runningForkId),
          undefined,
          '运行中分支不得自动加入任务',
        );

        const forkedRunning = await controller.resolveAgent(runningForkId);
        assert(!forkedRunning.error && forkedRunning.agent, '无法解析运行中分支会话');
        await turn(forkedRunning.agent, 'FORK_CONTINUATION');

        releaseHold();
        await runningPromise;
        assert(
          readSessionEvents(runningSrc).some(
            (e) => e.type === 'turn/end' && e.data.reason?.kind === 'completed',
          ),
          '运行中源会话被中断或未正常完成',
        );

        const blankSrc = await create('rdt-fork-blank-src');
        await turn(
          dispatchResolved.agent,
          `MOCK_TOOL:session_fork {"session_id":${JSON.stringify(blankSrc.session.id)}}`,
        );
        const blankToolResult = readSessionEvents(dispatchResolved.agent).findLast(
          (e) => e.type === 'tool/result',
        );
        assert(
          blankToolResult && blankToolResult.data.message?.isError === true,
          '空白源会话分叉应返回错误',
        );

        return {
          completedForkId,
          runningForkId,
          blankErrored: true,
        };
      } finally {
        releaseHold();
      }
    });

    await check(
      'B4 同源 JSON 路由 /lark-bridge/status 与 /lark-bridge/tasks 正常响应',
      async () => {
        const webServer = app.get('webServer');
        assert(webServer, '缺少 webServer 服务');
        const origin = webServer.getOrigin();

        const unauth = await fetch(`${origin}/lark-bridge/status`);
        assert.equal(unauth.status, 401);

        const entriesList: { url?: string }[] = [];
        app.emit(webServer, 'webserver/entry-url', origin, entriesList);
        const entryUrl = entriesList.find((e) => e.url)?.url;
        assert(entryUrl, '未能获取带 token 的入口地址');
        const loginRes = await fetch(entryUrl, { redirect: 'manual' });
        const setCookies =
          typeof loginRes.headers.getSetCookie === 'function'
            ? loginRes.headers.getSetCookie()
            : [loginRes.headers.get('set-cookie')].filter((v): v is string => Boolean(v));
        const cookie = setCookies.map((c) => c.split(';')[0]).join('; ');
        assert(cookie, '入口 token 未换取会话 cookie');

        const statusRes = await fetch(`${origin}/lark-bridge/status`, { headers: { cookie } });
        assert.equal(statusRes.status, 200);
        const statusBody = (await statusRes.json()) as {
          ok?: boolean;
          data?: Record<string, unknown>;
        };
        assert.equal(statusBody.ok, true);
        assert(
          statusBody.data &&
            'cli' in statusBody.data &&
            'bot' in statusBody.data &&
            'user' in statusBody.data,
        );
        assert.equal('ownerOpenId' in statusBody.data, false, '状态路由不得泄漏 ownerOpenId');

        const tasksRes = await fetch(`${origin}/lark-bridge/tasks`, { headers: { cookie } });
        assert.equal(tasksRes.status, 200);
        const tasksBody = (await tasksRes.json()) as {
          ok?: boolean;
          data?: { available?: unknown };
        };
        assert.equal(tasksBody.ok, true);
        assert.equal(typeof tasksBody.data?.available, 'boolean');
        return { origin, statusOk: statusBody.ok, tasksAvailable: tasksBody.data?.available };
      },
    );

    await check('B6 内联 MOCK_TEXT 控制定向回复且仅作用于当前回合', async () => {
      const a = await create('rdt-mock-text');
      await turn(a, 'MOCK_TEXT:第一行\n  第二行');
      await turn(a, 'MOCK_TEXT:   ');
      await turn(a, '普通消息');
      const replies = assistantReplies(a);
      assert.deepEqual(replies, [
        '第一行\n  第二行',
        'mock：MOCK_TEXT 缺少文本内容',
        'mock：已收到',
      ]);
      return { replies };
    });

    await check('B7 内联 MOCK_TOOL 支持多工具并行调用及未注册工具原子拦截', async () => {
      const controller = app.get('sessionController');
      assert(controller, '缺少 sessionController 服务');
      const created = await controller.create({
        workspaceId: WORKSPACE_ID,
        agentPreset: 'sa-dispatch',
      });
      const resolved = await controller.resolveAgent(created.sessionId);
      assert(!resolved.error && resolved.agent, '无法解析 SA-调度会话 agent');
      const a = resolved.agent;

      const multiCalls = await turn(
        a,
        'MOCK_TOOL:dispatch_note_list {"kind":"pending_task"}\nMOCK_TOOL:dispatch_note_list {"kind":"task_note"}',
      );
      assert.equal(multiCalls.length, 2, '单回合多工具并行调用应仅产生两次模型请求');
      const results = toolResults(a);
      assert.equal(results.length, 2, '应产生两条工具结果');
      const lastReply = assistantReplies(a).at(-1) ?? '';
      assert.equal(lastReply, `mock：工具返回 ${results[0]}\n${results[1]}`);

      const blockedCalls = await turn(
        a,
        'MOCK_TOOL:dispatch_note_list {"kind":"global_note"}\nMOCK_TOOL:missing_tool {"a":1}',
      );
      assert.equal(blockedCalls.length, 1, '包含未注册工具时应原子拒绝且不发起工具调用');
      assert.equal(toolResults(a).length, 2, '原子拒绝后不应新增任何工具结果');
      assert.equal(assistantReplies(a).at(-1), 'mock：工具不可用 (missing_tool)');
      return { toolResultCount: results.length, multiReply: lastReply };
    });

    await check('B8 会话接管路由、静默变化日志与下一次 pre-step 注入', async () => {
      const webServer = app.get('webServer') as
        | { getOrigin(): string; register?: unknown }
        | undefined;
      const controller = app.get('sessionController');
      const superAgent = app.get('larkSuperAgent');
      assert(webServer, '缺少 webServer 服务');
      assert(controller, '缺少 sessionController 服务');
      assert(superAgent, '缺少 larkSuperAgent 服务');
      assert(adapter, 'mock provider 未加载');

      const origin = webServer.getOrigin();
      const entriesList: { url?: string }[] = [];
      app.emit(webServer, 'webserver/entry-url', origin, entriesList);
      const entryUrl = entriesList.find((entry) => entry.url)?.url;
      assert(entryUrl, '未能获取带 token 的入口地址');
      const loginRes = await fetch(entryUrl, { redirect: 'manual' });
      const setCookies =
        typeof loginRes.headers.getSetCookie === 'function'
          ? loginRes.headers.getSetCookie()
          : [loginRes.headers.get('set-cookie')].filter((value): value is string => Boolean(value));
      const cookie = setCookies.map((value) => value.split(';')[0]).join('; ');
      assert(cookie, '入口 token 未换取会话 cookie');

      const dispatchResolved = await controller.resolveAgent('rdt-bridge-session');
      assert(!dispatchResolved.error && dispatchResolved.agent, '无法解析桥接调度会话 agent');
      const dispatchAgent = dispatchResolved.agent;
      const dispatchEventsBefore = readSessionEvents(dispatchAgent).length;
      const callsBefore = adapter.calls.length;

      const statusBeforeRes = await fetch(`${origin}/lark-super-agent/session/status`, {
        headers: { cookie },
      });
      assert.equal(statusBeforeRes.status, 200);
      const statusBefore = (await statusBeforeRes.json()) as {
        ok?: boolean;
        data?: { active?: boolean; available?: boolean; tasks?: unknown[] };
      };
      assert.equal(statusBefore.ok, true);
      assert.equal(statusBefore.data?.active, true);
      assert.equal(typeof statusBefore.data?.available, 'boolean');

      const target = await create('rdt-takeover-target');
      process.env.GIT_CONFIG_COUNT = '2';
      process.env.GIT_CONFIG_KEY_0 = 'user.name';
      process.env.GIT_CONFIG_VALUE_0 = 'Lark Super Agent RDT';
      process.env.GIT_CONFIG_KEY_1 = 'user.email';
      process.env.GIT_CONFIG_VALUE_1 = 'lark-rdt@example.invalid';

      const takeRes = await fetch(`${origin}/lark-super-agent/session/manage`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: target.session.id, action: 'takeover' }),
      });
      assert.equal(takeRes.status, 200);
      const takeBody = (await takeRes.json()) as {
        ok?: boolean;
        data?: { action?: string; taskId?: string; sessionId?: string };
      };
      assert.equal(takeBody.ok, true);
      assert.equal(takeBody.data?.action, 'takeover');
      assert.equal(takeBody.data?.sessionId, target.session.id);
      const taskId = takeBody.data?.taskId;
      assert(taskId, '接管响应缺少 taskId');
      assert(await superAgent.managedTask(target.session.id), '接管后未建立任务');

      const statusTakenRes = await fetch(`${origin}/lark-super-agent/session/status`, {
        headers: { cookie },
      });
      const statusTaken = (await statusTakenRes.json()) as {
        data?: { tasks?: Array<{ id?: string; sessionId?: string }> };
      };
      assert(
        statusTaken.data?.tasks?.some(
          (task) => task.id === taskId && task.sessionId === target.session.id,
        ),
        '状态接口未列出刚接管的会话',
      );

      const releaseRes = await fetch(`${origin}/lark-super-agent/session/manage`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: target.session.id, action: 'toggle' }),
      });
      assert.equal(releaseRes.status, 200);
      const releaseBody = (await releaseRes.json()) as { data?: { action?: string } };
      assert.equal(releaseBody.data?.action, 'release');
      assert.equal(await superAgent.managedTask(target.session.id), undefined);
      const archivedTask = JSON.parse(
        readFileSync(path.join(state.workspace, 'archive', taskId, 'task.json'), 'utf8'),
      ) as { endReason?: string };
      assert.equal(archivedTask.endReason, 'unmanaged');

      const repeatRes = await fetch(`${origin}/lark-super-agent/session/manage`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: target.session.id, action: 'release' }),
      });
      assert.equal(repeatRes.status, 400);
      const repeatBody = (await repeatRes.json()) as { error?: { code?: string } };
      assert.equal(repeatBody.error?.code, 'not-managed');

      assert.equal(adapter.calls.length, callsBefore, '界面接管或取消接管不应唤醒调度会话');
      assert.equal(
        readSessionEvents(dispatchAgent).length,
        dispatchEventsBefore,
        '界面接管或取消接管不应向调度会话发送立即消息',
      );

      const changesPath = path.join(state.workspace, 'session-changes.json');
      const changes = JSON.parse(readFileSync(changesPath, 'utf8')) as {
        changes?: Array<{ action?: string; taskId?: string; sessionId?: string }>;
      };
      assert.equal(changes.changes?.length, 2);
      assert(
        changes.changes.some(
          (change) =>
            change.action === 'release' &&
            change.taskId === taskId &&
            change.sessionId === target.session.id,
        ),
        '取消接管的变化记录未保留',
      );

      await turn(dispatchAgent, 'RDT_TAKEOVER_INJECT');
      const eventText = (event: SessionEvent): string =>
        event.data.message === undefined
          ? blockTexts(event.data.content).join('\n')
          : plain([event.data.message]);
      const injectedText = readSessionEvents(dispatchAgent)
        .slice(dispatchEventsBefore)
        .map(eventText)
        .join('\n');
      assert(injectedText.includes('<session_change'), '下一次 pre-step 未注入会话变化');
      assert(injectedText.includes('action="takeover"'));
      assert(injectedText.includes('action="release"'));

      const beforeSecondTurn = readSessionEvents(dispatchAgent).length;
      await turn(dispatchAgent, 'RDT_TAKEOVER_DEDUPE');
      const secondText = readSessionEvents(dispatchAgent)
        .slice(beforeSecondTurn)
        .map(eventText)
        .join('\n');
      assert(!secondText.includes('<session_change'), '会话变化被重复注入');
      const remaining = JSON.parse(readFileSync(changesPath, 'utf8')) as { changes?: unknown[] };
      assert.equal(remaining.changes?.length, 0, '注入后的变化记录未清理');
      return { taskId, target: target.session.id, injected: true };
    });

    writeFileSync(path.join(root, 'results.json'), JSON.stringify(results, null, 2));
    const fail = results.filter((r) => r.status === 'FAIL').length;
    console.log('RDT_DONE', JSON.stringify({ pass: results.length - fail, fail }));
    if (process.env.RDT_KEEPALIVE === '1') {
      console.log('RDT_KEEPALIVE');
    } else {
      for (const h of handles.reverse()) await h.dispose();
      await runtime.shutdown.shutdown(fail ? 1 : 0);
      process.exit(fail ? 1 : 0);
    }
  } catch (err) {
    console.error(err);
    const stack = err instanceof Error ? (err.stack ?? err.message) : String(err);
    writeFileSync(path.join(root, 'fatal.txt'), stack);
    writeFileSync(path.join(root, 'results.json'), JSON.stringify(results, null, 2));
    for (const h of handles.reverse()) {
      try {
        await h.dispose();
      } catch {
        // 忽略释放异常
      }
    }
    await runtime.shutdown.shutdown(1);
    process.exit(1);
  }
}

await main();
