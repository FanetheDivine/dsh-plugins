#!/usr/bin/env node
// 真机测试后端驱动：读取隔离状态 JSON，在同版本真实宿主中加载 dsh-plugin-meta-tools 与 mock provider 并运行 A1/B1-B6 用例。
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
  '在隔离真实宿主中运行 meta-tools 后端真机用例（A1、B1–B6），结果写入 profile 目录的 results.json。',
  '用法: node .agents/skills/real-device-test/scripts/run-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_KEEPALIVE=1 时结束后保留运行时。',
].join('\n');

/** 消息内容块最小结构。 */
interface ContentBlock {
  type?: string;
  text?: string;
  content?: readonly ContentBlock[];
}

/** 消息最小结构。 */
interface HostMessage {
  role?: string;
  content?: readonly ContentBlock[];
}

/** 提取消息中的全部文本。 */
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

/** 宿主运行时最小类型描述。 */
interface HostAgent {
  id: string;
  session: {
    id: string;
    snapshotEvents?: () => { type: string; data: { message: HostMessage } }[];
    events?: { type: string; data: { message: HostMessage } }[];
  };
  followup(msg: unknown): void;
  whenIdle(): Promise<void>;
}

/** 隔离宿主运行时句柄最小类型描述。 */
interface HostRuntime {
  ctx: {
    get(key: string): { calls: { provider?: string; tools?: { name?: string }[] }[] } | undefined;
    loader: {
      entries(): Iterable<{
        options: { name: string };
        fiber: { state: number; uid?: string };
        update(patch: { config: Record<string, unknown> }): Promise<void>;
      }>;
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

  // 清理上一轮残留，避免固定 sessionId 与落盘会话冲突
  for (const f of ['test-sessions', 'requests.jsonl', 'results.json', 'fatal.txt']) {
    rmSync(path.join(root, f), { recursive: true, force: true });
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

  process.chdir(root);
  const runtime = await runProfile({
    profile: state.profile,
    environment: createLaunchEnvironmentSnapshot([{ source: 'process', values: process.env }]),
    patchFiles: [],
    args: ['--no-open', '--port', '0'],
  });
  const app = runtime.ctx;
  const adapter = app.get('rdtMock');
  const entry = [...app.loader.entries()].find((e) => e.options.name === state.plugin);
  const results: { label: string; status: 'PASS' | 'FAIL'; detail?: unknown; error?: string }[] =
    [];
  const handles: { agent: HostAgent; dispose(): Promise<void> }[] = [];

  const FIBER_ACTIVE = 2;
  const FIBER_FAILED = 3;

  const config = async (patch: Record<string, unknown> = {}): Promise<void> => {
    assert(entry, `loader 中找不到 ${state.plugin}`);
    await entry.update({ config: { ...patch } });
    await app.loader.await();
  };

  const create = async (id: string): Promise<HostAgent> => {
    const h = await app.agents.create({
      sessionId: id,
      meta: { cwd: state.workspace },
      agentOptions: { provider: 'mock', model: 'mock-model' },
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

  const events = (agent: HostAgent) =>
    typeof agent.session.snapshotEvents === 'function'
      ? agent.session.snapshotEvents()
      : (agent.session.events ?? []);
  const typed = (agent: HostAgent, type: string) => events(agent).filter((e) => e.type === type);
  const toolResults = (agent: HostAgent) =>
    typed(agent, 'tool/result').map((e) => plain([e.data.message]));
  const assistantReplies = (agent: HostAgent) =>
    events(agent)
      .filter((e) => e.data?.message?.role === 'assistant')
      .map((e) => plain([e.data.message]));
  const hasTool = (call: { tools?: { name?: string }[] } | undefined, name: string) =>
    (call?.tools ?? []).some((t) => t.name === name);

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
    await check('A1 隔离环境、版本对齐、插件装载与仓库 dist 一致', async () => {
      assert.equal(actualDshVersion, expectedDshVersion, '隔离宿主版本与插件锁定版本不一致');
      assert(adapter, 'mock provider 未加载');
      assert(entry, `loader 中找不到 ${state.plugin}`);
      assert.equal(entry.fiber.state, FIBER_ACTIVE, '插件未激活');
      const providers = await app.llm.listProviders();
      assert.deepEqual(
        providers.map((p) => p.id),
        ['mock'],
        '应只启用 mock provider',
      );
      const installed = path.join(root, 'node_modules', state.plugin);
      const sha = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex');
      assert.equal(
        sha(path.join(installed, 'dist', 'index.mjs')),
        sha(path.join(state.pkgDir, 'dist', 'index.mjs')),
        '已安装的 dist 与仓库不一致',
      );
      assert(app.tools.get('workspace_list'), 'workspace_list 未注册');
      assert(app.tools.get('list_models'), 'list_models 未注册');
      assert(app.tools.get('list_presets'), 'list_presets 未注册');
      const manifest = JSON.parse(
        readFileSync(path.join(installed, 'package.json'), 'utf8'),
      ) as Record<string, unknown>;
      return {
        dshVersion: actualDshVersion,
        version: manifest.version,
        sha: sha(path.join(installed, 'dist', 'index.mjs')).slice(0, 12),
      };
    });

    if (results[0]?.status !== 'PASS') throw new Error('装载失败，中止后续用例');

    await check(
      'B1 默认元工具可用：workspace_list、list_models、list_presets 与 session_list 返回隔离数据',
      async () => {
        const a = await create('rdt-meta-read');
        const calls = await turn(
          a,
          [
            'MOCK_TOOL:workspace_list {}',
            'MOCK_TOOL:list_models {}',
            'MOCK_TOOL:list_presets {}',
            'MOCK_TOOL:session_list {}',
          ].join('\n'),
        );
        assert.equal(calls.length, 2, '单回合四工具并行调用应产生两次模型请求');
        const res = toolResults(a);
        assert.equal(res.length, 4, `应收到四条工具结果，实际 ${res.length}`);
        assert(res[0]?.includes('test-workspace'), `workspace_list 缺少隔离工作区：${res[0]}`);
        assert(res[1]?.includes('mock-model'), `list_models 缺少 mock-model：${res[1]}`);
        assert(res[2]?.includes('standard'), `list_presets 缺少 standard：${res[2]}`);
        return {
          tools: ['workspace_list', 'list_models', 'list_presets', 'session_list'],
          resultCount: res.length,
        };
      },
    );

    await check('B2 隔离目录工作区增改删闭环（workspace_create / rename / remove）', async () => {
      const extraDir = path.join(state.runRoot, 'extra-workspace');
      mkdirSync(extraDir, { recursive: true });
      try {
        const a = await create('rdt-workspace-crud');
        await turn(
          a,
          `MOCK_TOOL:workspace_create ${JSON.stringify({ path: extraDir, title: 'RDT Extra' })}`,
        );
        const createdText = toolResults(a).at(-1) ?? '';
        assert(
          createdText.includes('workspace created: RDT Extra'),
          `workspace_create 结果异常：${createdText}`,
        );
        const idMatch = /^id:\s*(\S+)$/m.exec(createdText);
        assert(idMatch?.[1], `workspace_create 未返回工作区 id：${createdText}`);
        const workspaceId = idMatch[1];

        await turn(
          a,
          `MOCK_TOOL:workspace_rename ${JSON.stringify({ workspace_id: workspaceId, title: 'RDT Renamed' })}`,
        );
        const renamedText = toolResults(a).at(-1) ?? '';
        assert(
          renamedText.includes('workspace renamed: RDT Renamed'),
          `workspace_rename 结果异常：${renamedText}`,
        );

        await turn(
          a,
          `MOCK_TOOL:workspace_remove ${JSON.stringify({ workspace_id: workspaceId })}`,
        );
        const removedText = toolResults(a).at(-1) ?? '';
        assert(
          removedText.includes(`removed workspace ${workspaceId}`),
          `workspace_remove 结果异常：${removedText}`,
        );
        return { workspaceId, removed: true };
      } finally {
        rmSync(extraDir, { recursive: true, force: true });
      }
    });

    await check('B3 volatile 工具开关热更新不重启：关闭与恢复 workspace_list', async () => {
      assert(entry);
      const uid = entry.fiber.uid;
      await config({ workspace_list: false });
      assert.equal(entry.fiber.uid, uid, 'volatile 工具开关热更新不应重启插件');
      assert.equal(app.tools.get('workspace_list'), undefined, '关闭后 workspace_list 不应注册');

      const a = await create('rdt-toggle-off');
      const offCalls = await turn(a, 'MOCK_TOOL:workspace_list {}');
      assert.equal(offCalls.length, 1);
      assert(!hasTool(offCalls[0], 'workspace_list'), '关闭后 workspace_list 不应出现在请求中');
      assert(hasTool(offCalls[0], 'list_models'), '其他开启的工具应继续存在');

      await config({ workspace_list: true });
      assert.equal(entry.fiber.uid, uid, '恢复开关同样不应重启插件');
      assert(app.tools.get('workspace_list'), '恢复后 workspace_list 应重新注册');

      const b = await create('rdt-toggle-on');
      const onCalls = await turn(b, 'MOCK_TOOL:workspace_list {}');
      assert.equal(onCalls.length, 2);
      assert(hasTool(onCalls[0], 'workspace_list'), '恢复后 workspace_list 应重新可见');
      return { uid, restored: true };
    });

    await check('B4 严格配置校验拒绝未知键与半配默认模型，恢复后重新激活', async () => {
      assert(entry);
      let rejectedUnknown = false;
      try {
        await config({ bogus: 1 });
      } catch {
        rejectedUnknown = true;
      }
      assert(
        rejectedUnknown || entry.fiber.state === FIBER_FAILED,
        `未知配置键应被拒绝，实际 state=${entry.fiber.state}`,
      );

      let rejectedHalfModel = false;
      try {
        await config({ session_provider: 'mock', session_model: '' });
      } catch {
        rejectedHalfModel = true;
      }
      assert(
        rejectedHalfModel || entry.fiber.state === FIBER_FAILED,
        `半配默认模型应被拒绝，实际 state=${entry.fiber.state}`,
      );

      await config({});
      assert.equal(entry.fiber.state, FIBER_ACTIVE, '恢复默认配置后插件应重新激活');
      assert(app.tools.get('workspace_list'), '恢复后 workspace_list 应恢复注册');
      return { rejectedUnknown, rejectedHalfModel, recovered: true };
    });

    await check('B5 内联 MOCK_TEXT 控制定向回复且仅作用于当前回合', async () => {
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

    await check('B6 内联 MOCK_TOOL 支持多工具并行调用及未注册工具原子拦截', async () => {
      const a = await create('rdt-mock-tool');
      const multiCalls = await turn(a, 'MOCK_TOOL:workspace_list {}\nMOCK_TOOL:list_models {}');
      assert.equal(multiCalls.length, 2, '单回合多工具并行调用应仅产生两次模型请求');
      const multiResults = toolResults(a);
      assert.equal(multiResults.length, 2, '应收到两条工具结果');
      assert(multiResults[0]?.includes('test-workspace'), `首条工具结果错误：${multiResults[0]}`);
      assert(multiResults[1]?.includes('mock-model'), `次条工具结果错误：${multiResults[1]}`);
      const lastReply = assistantReplies(a).at(-1) ?? '';
      assert(lastReply.includes('test-workspace'), `汇总回复缺少工作区：${lastReply}`);
      assert(lastReply.includes('mock-model'), `汇总回复缺少模型：${lastReply}`);

      const blockedCalls = await turn(
        a,
        'MOCK_TOOL:workspace_list {}\nMOCK_TOOL:missing_tool {"a":1}',
      );
      assert.equal(blockedCalls.length, 1, '包含未注册工具时应原子拒绝且不发起工具调用');
      assert.equal(toolResults(a).length, 2, '原子拒绝后不应新增任何工具结果');
      assert.equal(assistantReplies(a).at(-1), 'mock：工具不可用 (missing_tool)');
      return { toolResultCount: toolResults(a).length, multiReply: lastReply };
    });

    writeFileSync(path.join(root, 'results.json'), JSON.stringify(results, null, 2), 'utf8');
    const fail = results.filter((r) => r.status === 'FAIL').length;
    console.log('RDT_DONE', JSON.stringify({ pass: results.length - fail, fail }));
    if (process.env.RDT_KEEPALIVE === '1') {
      console.log('RDT_KEEPALIVE');
    } else {
      for (const h of handles.reverse()) await h.dispose();
      await runtime.shutdown.shutdown(fail ? 1 : 0);
    }
  } catch (err) {
    console.error(err);
    const stack = err instanceof Error ? (err.stack ?? err.message) : String(err);
    writeFileSync(path.join(root, 'fatal.txt'), stack, 'utf8');
    writeFileSync(path.join(root, 'results.json'), JSON.stringify(results, null, 2), 'utf8');
    for (const h of handles.reverse()) {
      try {
        await h.dispose();
      } catch {
        // 忽略清理异常
      }
    }
    await runtime.shutdown.shutdown(1);
  }
}

await main();
