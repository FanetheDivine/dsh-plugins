#!/usr/bin/env node
// 真机测试后端驱动：读取隔离状态 JSON，在同版本真实宿主中加载插件与 mock provider 并运行 A1/B0-B11 用例。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  '在隔离真实宿主中运行后端真机用例（A1、B0–B11），结果写入 profile 目录的 results.json。',
  '用法: node .agents/skills/real-device-test/scripts/run-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_KEEPALIVE=1 时结束后保留运行时。',
].join('\n');

/** 被测工具名。 */
const TOOL_NAME = 'skill_search';

/** 全局技能路由路径。 */
const ROUTE = '/api/skill-folder/skills';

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
interface HostSessionEvent {
  type: string;
  seq?: number;
  data: {
    message?: HostMessage;
    source?: { kind?: string };
    error?: unknown;
  };
}

/** 工具定义最小结构。 */
interface HostToolDef {
  name?: string;
  description?: string;
  parameters?: {
    properties?: Record<string, { type?: string }>;
  };
}

/** 模型调用记录最小结构。 */
interface MockCall {
  provider?: string;
  tools?: readonly HostToolDef[];
  messages?: readonly HostMessage[];
}

/** 宿主技能条目最小结构。 */
interface HostSkillEntry {
  name: string;
  invocation?: { modelInvocable?: boolean };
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
    snapshotEvents?: () => HostSessionEvent[];
    events?: HostSessionEvent[];
  };
  followup(msg: unknown): void;
  whenIdle(): Promise<void>;
}

/** 隔离宿主运行时句柄最小类型描述。 */
interface HostRuntime {
  ctx: {
    get(key: 'rdtMock'): { calls: MockCall[] } | undefined;
    get(key: 'agentPresets'):
      | {
          resolve(id: string): Promise<{ id: string }>;
          mount(agentCtx: unknown, presetId: string): Promise<void>;
        }
      | undefined;
    get(key: 'skills'):
      | {
          snapshot(opts: Record<string, unknown>): Promise<{
            skills?: readonly HostSkillEntry[];
            complete?: boolean;
          }>;
          registerProvider?: (
            factory: (control: { invalidate(): void }) => {
              name: string;
              list(): Promise<{ candidates: unknown[]; complete: boolean }>;
              get(): Promise<unknown>;
            },
          ) => () => void;
        }
      | undefined;
    get(key: 'webServer'):
      | {
          getOrigin(): string;
        }
      | undefined;
    get(key: 'connection'):
      | {
          authenticatedUrl?: (url: string) => string;
        }
      | undefined;
    emit(target: unknown, event: string, url: string, entries: { url?: string }[]): void;
    loader: {
      entries(): Iterable<{
        options: { name: string };
        fiber: { state: number; uid?: string };
        update(patch: { config: Record<string, unknown> }): Promise<void>;
      }>;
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

/** 测试结果条目。 */
interface TestResultEntry {
  label: string;
  status: 'PASS' | 'FAIL' | 'SKIP';
  detail?: unknown;
  note?: string;
  error?: string;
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
  const { installModelSelection } = (await import(
    pathToFileURL(req.resolve('@deepseek-ai/dsh-agent')).href
  )) as { installModelSelection: (agentCtx: unknown) => void };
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
  const results: TestResultEntry[] = [];
  const handles: { agent: HostAgent; dispose(): Promise<void> }[] = [];

  const FIBER_ACTIVE = 2;
  const base = { folders: [] };
  const shared: { available: string[]; chosen: string[] } = { available: [], chosen: [] };

  const config = async (patch: Record<string, unknown> = {}): Promise<void> => {
    assert(entry, `loader 中找不到 ${state.plugin}`);
    await entry.update({ config: { ...base, ...patch } });
    await app.loader.await();
  };

  let presetSession:
    | {
        presets: {
          resolve(id: string): Promise<{ id: string }>;
          mount(agentCtx: unknown, presetId: string): Promise<void>;
        };
        preset: { id: string };
      }
    | undefined;

  const standardPreset = async () => {
    if (presetSession === undefined) {
      const presets = app.get('agentPresets');
      if (presets === undefined) {
        throw new Error(
          '宿主缺少 agentPresets 服务，无法挂 standard preset；请确认宿主版本与 package.json 的 @deepseek-ai/dsh-agent 一致',
        );
      }
      presetSession = { presets, preset: await presets.resolve('standard') };
    }
    return presetSession;
  };

  const create = async (id: string): Promise<HostAgent> => {
    const { presets, preset } = await standardPreset();
    const h = await app.agents.create({
      sessionId: id,
      meta: { cwd: state.workspace },
      agentOptions: { provider: 'mock', model: 'mock-model' },
      setup: async (agentCtx: unknown) => {
        installModelSelection(agentCtx);
        await presets.mount(agentCtx, preset.id);
      },
    });
    handles.push(h);
    return h.agent;
  };

  const turn = async (agent: HostAgent, text: string, timeout = 60000): Promise<MockCall[]> => {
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
      if (timer !== undefined) clearTimeout(timer);
    }
    const calls = adapter.calls.slice(n);
    assert(
      calls.every((c) => c.provider === 'mock'),
      '出现了发往真实模型的请求',
    );
    return calls;
  };

  const probe = (agent: HostAgent) => turn(agent, '真机测试：请回复');

  const events = (agent: HostAgent): HostSessionEvent[] =>
    typeof agent.session.snapshotEvents === 'function'
      ? agent.session.snapshotEvents()
      : (agent.session.events ?? []);

  const typed = (agent: HostAgent, type: string): HostSessionEvent[] =>
    events(agent).filter((e) => e.type === type);

  const toolResults = (agent: HostAgent) =>
    typed(agent, 'tool/result').map((e) => plain([e.data.message]));

  const assistantReplies = (agent: HostAgent) =>
    events(agent)
      .filter((e) => e.data?.message?.role === 'assistant')
      .map((e) => plain([e.data.message]));

  const toolDef = (call: MockCall | undefined): HostToolDef | undefined =>
    (call?.tools ?? []).find((t) => t.name === TOOL_NAME);

  const catalogOf = (calls: readonly MockCall[]) => {
    const text = plain(calls.flatMap((call) => call.messages ?? []));
    const available = /<available_skills>([\s\S]*?)<\/available_skills>/.exec(text)?.[1];
    const folders = /<skill_folders>([\s\S]*?)<\/skill_folders>/.exec(text)?.[1];
    const names = [...(available ?? '').matchAll(/^- `([^`]+)`/gm)]
      .map((m) => m[1])
      .filter((name): name is string => typeof name === 'string');
    return { text, available, folders, names };
  };

  const toolOutcome = (agent: HostAgent) => {
    const list = typed(agent, 'tool/result');
    assert.equal(list.length, 1, `本轮应有 1 条工具结果，实际 ${list.length}`);
    const event = list[0];
    assert(event, '缺少工具结果事件');
    const message = event.data.message;
    return {
      event,
      text: plain([message]),
      isError: message?.isError === true || event.data.error !== undefined,
    };
  };

  const toolPayload = (agent: HostAgent) => {
    const outcome = toolOutcome(agent);
    assert(!outcome.isError, `工具报错：${outcome.text}`);
    const line = outcome.text.split('\n', 1)[0] ?? '';
    try {
      const data = JSON.parse(line) as {
        results: { name: string; description: string }[];
        more: boolean;
        complete: boolean;
      };
      return { ...outcome, data };
    } catch {
      throw new Error(`工具结果首行不是 JSON：${line}`);
    }
  };

  const searchCase = (payload: Record<string, unknown>) =>
    `MOCK_TOOL:${TOOL_NAME} ${JSON.stringify(payload)}`;

  const check = async (label: string, fn: () => Promise<unknown>): Promise<void> => {
    try {
      const detail = await fn();
      if (results.at(-1)?.label === label && results.at(-1)?.status === 'SKIP') return;
      results.push({ label, status: 'PASS', detail });
      console.log('PASS', label, JSON.stringify(detail ?? {}));
    } catch (err) {
      const msg = err instanceof Error ? (err.stack ?? err.message) : String(err);
      results.push({ label, status: 'FAIL', error: msg });
      console.error('FAIL', label, msg);
    }
  };

  const skip = (label: string, reason: string): void => {
    results.push({ label, status: 'SKIP', note: reason });
    console.log('SKIP', label, reason);
  };

  const globalSkillNames = async (): Promise<string[]> => {
    const snapshot = await app.get('skills')?.snapshot({});
    return (snapshot?.skills ?? [])
      .filter((skill) => skill.invocation?.modelInvocable === true)
      .map((skill) => skill.name);
  };

  const foldableNames = async (calls: readonly MockCall[]): Promise<string[]> => {
    const global = new Set(await globalSkillNames());
    return catalogOf(calls).names.filter((name) => global.has(name));
  };

  try {
    await check('A1 隔离环境、版本对齐、插件装载与仓库 dist 一致', async () => {
      assert.equal(actualDshVersion, expectedDshVersion, '隔离宿主版本与插件锁定版本不一致');
      assert(adapter, 'mock provider 未加载');
      assert(entry, `loader 中找不到 ${state.plugin}`);
      assert.equal(entry.fiber.state, FIBER_ACTIVE, '插件未激活');
      const providers = await app.llm.listProviders();
      assert(
        providers.some((p) => p.id === 'mock'),
        'provider 列表缺少 mock',
      );
      const installed = path.join(root, 'node_modules', state.plugin);
      const version = (dir: string) =>
        (JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as { version?: string })
          .version;
      assert.equal(version(installed), version(state.pkgDir), '加载的版本与仓库不一致');
      const hash = (f: string) =>
        createHash('sha256').update(readFileSync(f)).digest('hex').slice(0, 12);
      const sha = hash(path.join(installed, 'dist', 'index.mjs'));
      if (process.env.RDT_PATCHED_DIST === '1') {
        return {
          version: version(installed),
          sha,
          repoDist: hash(path.join(state.pkgDir, 'dist', 'index.mjs')),
        };
      }
      assert.equal(
        sha,
        hash(path.join(state.pkgDir, 'dist', 'index.mjs')),
        '加载产物与仓库 dist 不一致',
      );
      return { version: version(installed), sha };
    });
    if (results.at(-1)?.status !== 'PASS') throw new Error('装载失败，中止后续用例');

    await check('B0 preset 会话包含技能目录消息', async () => {
      await config();
      const a = await create('rdt-shape');
      const calls = await turn(a, '真机测试：请回复');
      const tools = (calls[0]?.tools ?? [])
        .map((t) => t.name)
        .filter((name): name is string => typeof name === 'string');
      assert(tools.includes('skill'), '首个请求缺少 skill 工具，standard preset 未挂上');
      assert(tools.includes(TOOL_NAME), `首个请求缺少 ${TOOL_NAME}，插件未注册检索工具`);
      const catalogs = typed(a, 'user/message').filter(
        (e) => e.data.source?.kind === 'skill-catalog',
      );
      assert.equal(
        catalogs.length,
        1,
        `会话应有 1 条技能目录消息，实际 ${catalogs.length}；根作用域启用 tool-skill 会删掉 preset 的目录`,
      );
      const catalog = catalogOf(calls);
      assert(catalog.available !== undefined, '请求中没有 <available_skills> 目录');
      return {
        tools: tools.filter((name) => /skill/.test(name)),
        catalogSeq: catalogs[0]?.seq,
        listed: catalog.names.length,
      };
    });

    await check('B1 首个请求携带 skill_search 工具定义', async () => {
      await config();
      const a = await create('rdt-tool');
      const calls = await turn(a, '真机测试：请回复');
      assert.equal(calls.length, 1, `首个请求应为 1 次，实际 ${calls.length}`);
      const tool = toolDef(calls[0]);
      assert(tool, `首个请求未携带 ${TOOL_NAME}`);
      const properties = tool.parameters?.properties ?? {};
      for (const key of ['query', 'folder', 'limit', 'offset']) {
        assert(properties[key], `工具参数缺少 ${key}`);
      }
      assert.equal(properties.limit?.type, 'integer', 'limit 应为整数');
      assert.match(String(tool.description), /skill/i, '工具说明应描述技能检索');
      const catalog = catalogOf(calls);
      shared.available = await foldableNames(calls);
      shared.chosen = shared.available.slice(0, 2);
      assert(catalog.available !== undefined, '请求中没有 <available_skills> 目录');
      return {
        tool: TOOL_NAME,
        parameters: Object.keys(properties),
        availableSkills: catalog.names.length,
        globalSkills: shared.available.length,
      };
    });

    await check('B2 query 检索返回按相关度排序的结果', async () => {
      const chosen = shared.chosen[0];
      if (chosen === undefined) {
        skip('B2 query 检索返回按相关度排序的结果', '宿主里没有可检索的全局技能');
        return undefined;
      }
      await config();
      const a = await create('rdt-query');
      await turn(a, searchCase({ query: chosen }));
      const { data } = toolPayload(a);
      assert(data.results.length > 0, `查询 ${chosen} 没有结果`);
      const first = data.results[0];
      assert(first, '结果首项不存在');
      assert.equal(first.name, chosen, `首位应是 ${chosen}，实际 ${first.name}`);
      assert.equal(typeof first.description, 'string', '结果应包含 description 字符串');
      assert.equal(typeof data.more, 'boolean', '结果应包含 more 布尔值');
      assert.equal(typeof data.complete, 'boolean', '结果应包含 complete 布尔值');
      return {
        query: chosen,
        count: data.results.length,
        first,
        complete: data.complete,
      };
    });

    await check('B3 folder 检索列出该文件夹成员', async () => {
      if (shared.chosen.length === 0) {
        skip('B3 folder 检索列出该文件夹成员', '宿主里没有可折叠的全局技能');
        return undefined;
      }
      const members = shared.chosen;
      await config({
        folders: [{ name: 'rdt-folder', description: '真机测试文件夹', skills: members }],
      });
      assert(entry, `loader 中找不到 ${state.plugin}`);
      assert.equal(entry.fiber.state, FIBER_ACTIVE, '配置文件夹后插件应仍然激活');
      const a = await create('rdt-folder');
      await turn(a, searchCase({ folder: 'rdt-folder' }));
      const { data } = toolPayload(a);
      const names = data.results.map((hit) => hit.name);
      assert.deepEqual(
        names,
        [...members].sort(),
        `成员应为 ${members.join(', ')}，实际 ${names.join(', ')}`,
      );
      assert(
        data.results.every((hit) => typeof hit.description === 'string'),
        '每条结果都应包含 description 字符串',
      );
      assert.equal(data.more, false, '成员总数不超过默认分页时 more 应为 false');
      assert.equal(typeof data.complete, 'boolean', '结果应包含 complete 布尔值');
      return { folder: 'rdt-folder', members: names };
    });

    await check('B4 既无 query 也无 folder 时报工具错误', async () => {
      await config();
      const a = await create('rdt-noargs');
      await turn(a, searchCase({}));
      const outcome = toolOutcome(a);
      assert(outcome.isError, `应报工具错误，实际返回：${outcome.text}`);
      assert.match(
        outcome.text,
        /provide query or folder/,
        `错误信息应指出缺少参数：${outcome.text}`,
      );
      return { error: outcome.text.slice(0, 200) };
    });

    await check('B5 limit 超出 1–20 时报工具错误', async () => {
      await config();
      const a = await create('rdt-badlimit');
      const query = shared.chosen[0] ?? 'skill';
      await turn(a, searchCase({ query, limit: 99 }));
      const outcome = toolOutcome(a);
      assert(outcome.isError, `应报工具错误，实际返回：${outcome.text}`);
      assert.match(
        outcome.text,
        /limit must be an integer from 1 to 20/,
        `错误信息应指出 limit 越界：${outcome.text}`,
      );
      return { error: outcome.text.slice(0, 200) };
    });

    await check('B6 配置文件夹后请求目录折叠为 <skill_folders>', async () => {
      const chosen = shared.chosen[0];
      if (chosen === undefined) {
        skip('B6 配置文件夹后请求目录折叠为 <skill_folders>', '宿主里没有可折叠的全局技能');
        return undefined;
      }
      await config({ folders: [{ name: 'rdt-fold', description: '真机测试', skills: [chosen] }] });
      const a = await create('rdt-fold');
      const calls = await probe(a);
      const catalog = catalogOf(calls);
      assert(catalog.available !== undefined, '请求中没有 <available_skills> 目录');
      assert(catalog.folders !== undefined, '请求中没有 <skill_folders> 块');
      assert(
        catalog.folders.includes('rdt-fold'),
        `<skill_folders> 未列出 rdt-fold：${catalog.folders}`,
      );
      assert(
        catalog.folders.includes('1 skills'),
        `<skill_folders> 未给出成员数：${catalog.folders}`,
      );
      assert(!catalog.names.includes(chosen), `${chosen} 已折叠，但 <available_skills> 仍列出了它`);
      return { folder: 'rdt-fold', foldedSkill: chosen, listedSkills: catalog.names.length };
    });

    await check('B7 folders 为空时目录保持原生列表', async () => {
      await config({ folders: [] });
      const a = await create('rdt-plain');
      const calls = await probe(a);
      const catalog = catalogOf(calls);
      assert(catalog.available !== undefined, '请求中没有 <available_skills> 目录');
      assert.equal(
        catalog.folders,
        undefined,
        `空配置不应产生 <skill_folders>：${catalog.folders}`,
      );
      const chosen = shared.chosen[0];
      if (chosen !== undefined) {
        assert(catalog.names.includes(chosen), `空配置下 ${chosen} 应逐项列出`);
      }
      return { listed: catalog.names.length, folded: false };
    });

    await check('B9 目录抖动时每轮只注入一份目录', async () => {
      const chosen = shared.chosen[0];
      if (chosen === undefined) {
        skip('B9 目录抖动时每轮只注入一份目录', '宿主里没有可折叠的全局技能');
        return undefined;
      }
      await config({
        folders: [{ name: 'rdt-dedupe', description: '真机测试', skills: [chosen] }],
      });
      const registry = app.get('skills');
      assert(registry && typeof registry.registerProvider === 'function', '缺少 registerProvider');
      // 抖动 provider：发现完整性在轮次之间翻转，等价于缺陷的触发条件
      const flaky = { complete: false, calls: 0 };
      let control: { invalidate(): void } | undefined;
      const unregister = registry.registerProvider((c) => {
        control = c;
        return {
          name: 'rdt-flaky',
          list: async () => {
            flaky.calls += 1;
            return { candidates: [], complete: flaky.complete };
          },
          get: async () => undefined,
        };
      });
      try {
        const requestText = (calls: readonly MockCall[]) =>
          plain(calls.flatMap((call) => call.messages ?? []));
        const countCatalogs = (calls: readonly MockCall[]) =>
          requestText(calls).split('<available_skills>').length - 1;
        const a = await create('rdt-catalog-dedupe');
        await probe(a);
        for (let round = 0; round < 4; round += 1) {
          flaky.complete = round % 2 === 0;
          assert(control, 'provider 控制器未就绪');
          control.invalidate();
          const observed: { complete?: boolean } = await registry.snapshot({});
          assert.equal(observed.complete, flaky.complete, '抖动 provider 未改变发现完整性');
          const calls = await probe(a);
          assert.equal(countCatalogs(calls), 1, `第 ${round + 2} 轮请求应只有 1 份目录`);
          assert(
            !requestText(calls).includes('The available skill catalog changed.'),
            `第 ${round + 2} 轮出现了「目录已变化」首句`,
          );
        }
        const catalogs = typed(a, 'user/message').filter(
          (event) => event.data.source?.kind === 'skill-catalog',
        );
        assert.equal(catalogs.length, 1, `会话应只写 1 条目录消息，实际 ${catalogs.length}`);
        assert(flaky.calls >= 3, `抖动 provider 未被反复调用：${flaky.calls}`);
        return { turns: 5, catalogs: catalogs.length, providerCalls: flaky.calls };
      } finally {
        unregister();
      }
    });

    await check('B8 运行中的服务器返回全局技能 JSON', async () => {
      const webServer = app.get('webServer');
      assert(webServer, '缺少 webServer 服务');
      assert.equal(typeof webServer.getOrigin, 'function', 'webServer 没有 getOrigin()');
      const origin = webServer.getOrigin();
      const connection = app.get('connection');
      assert(connection, '缺少 connection 服务');
      const entries: { url?: string }[] = [];
      app.emit(webServer, 'webserver/entry-url', `${origin}/`, entries);
      const entryUrl =
        entries[0]?.url ??
        (typeof connection.authenticatedUrl === 'function'
          ? connection.authenticatedUrl(`${origin}/`)
          : undefined);
      assert(entryUrl, '无法获取带启动 token 的入口 URL');
      // 浏览器的第一条请求用启动 token 换会话 cookie，之后的同源请求带 cookie
      const handshake = await fetch(entryUrl, {
        redirect: 'manual',
      });
      const cookies = (handshake.headers.getSetCookie?.() ?? []).map((c) => c.split(';', 1)[0]);
      assert(cookies.length > 0, `启动 token 未换到会话 cookie：HTTP ${handshake.status}`);
      const response = await fetch(`${origin}${ROUTE}`, {
        headers: { cookie: cookies.join('; ') },
      });
      assert.equal(response.status, 200, `${ROUTE} 返回 HTTP ${response.status}`);
      const body = (await response.json()) as {
        skills?: { name?: unknown; source?: unknown }[];
        complete?: unknown;
      };
      assert(
        Array.isArray(body.skills),
        `响应缺少 skills 数组：${JSON.stringify(body).slice(0, 200)}`,
      );
      assert.equal(typeof body.complete, 'boolean', '响应缺少 complete 布尔值');
      assert(body.skills.length > 0, '全局技能列表为空');
      assert(
        body.skills.every(
          (skill) => typeof skill.name === 'string' && typeof skill.source === 'string',
        ),
        '技能条目缺少 name 或 source',
      );
      const chosen = shared.chosen[0];
      if (chosen !== undefined) {
        assert(
          body.skills.some((skill) => skill.name === chosen),
          `路由返回的列表缺少 ${chosen}`,
        );
      }
      return { status: response.status, skills: body.skills.length, complete: body.complete };
    });

    await check('B10 内联 MOCK_TEXT 控制定向回复且仅作用于当前回合', async () => {
      await config();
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

    await check('B11 内联 MOCK_TOOL 支持多工具并行调用及未注册工具原子拦截', async () => {
      await config();
      const a = await create('rdt-mock-tool');

      const multiCalls = await turn(
        a,
        `MOCK_TOOL:${TOOL_NAME} {"query":"rdt-alpha"}\nMOCK_TOOL:${TOOL_NAME} {"query":"rdt-beta"}`,
      );
      assert.equal(multiCalls.length, 2, '单回合多工具并行调用应仅产生两次模型请求');
      const out = toolResults(a);
      assert.equal(out.length, 2, '并行调用应产生两条工具结果');
      const lastReply = assistantReplies(a).at(-1) ?? '';
      assert(out[0] && lastReply.includes(out[0]), `汇总回复缺少 first：${lastReply}`);
      assert(out[1] && lastReply.includes(out[1]), `汇总回复缺少 second：${lastReply}`);

      const blockedCalls = await turn(
        a,
        `MOCK_TOOL:${TOOL_NAME} {"query":"should-not-run"}\nMOCK_TOOL:missing_tool {"a":1}`,
      );
      assert.equal(blockedCalls.length, 1, '包含未注册工具时应原子拒绝且不发起工具调用');
      assert.equal(toolResults(a).length, 2, '原子拒绝后不应新增任何工具结果');
      assert.equal(assistantReplies(a).at(-1), 'mock：工具不可用 (missing_tool)');
      return { toolResultCount: toolResults(a).length, multiReply: lastReply };
    });

    writeFileSync(path.join(root, 'results.json'), JSON.stringify(results, null, 2), 'utf8');
    const fail = results.filter((r) => r.status === 'FAIL').length;
    const skipCount = results.filter((r) => r.status === 'SKIP').length;
    console.log(
      'RDT_DONE',
      JSON.stringify({ pass: results.length - fail - skipCount, fail, skip: skipCount }),
    );
    if (process.env.RDT_KEEPALIVE === '1') {
      console.log('RDT_KEEPALIVE');
    } else {
      for (const h of handles.reverse()) await h.dispose();
      await runtime.shutdown.shutdown(fail ? 1 : 0);
    }
  } catch (err) {
    console.error(err);
    const msg = err instanceof Error ? (err.stack ?? err.message) : String(err);
    writeFileSync(path.join(root, 'fatal.txt'), msg, 'utf8');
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
