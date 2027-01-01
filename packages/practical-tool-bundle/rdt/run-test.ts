#!/usr/bin/env node
// 真机测试后端驱动：读取隔离状态 JSON，在同版本真实宿主中加载组合包插件与 mock provider，校验全部功能行启用（A1–A3）。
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
  '在隔离真实宿主中运行组合包后端真机用例（A1–A3），结果写入 profile 目录的 results.json。',
  '用法: node .agents/skills/real-device-test/scripts/run-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_KEEPALIVE=1 时结束后保留运行时。',
].join('\n');

/** Loader 条目最小类型描述。 */
interface LoaderEntry {
  id: string;
  disabled: boolean;
  options: { name: string };
  fiber?: { state: number; uid?: string };
}

/** 隔离宿主运行时句柄最小类型描述。 */
interface HostRuntime {
  ctx: {
    get(key: string): unknown;
    loader: { entries(): Iterable<LoaderEntry> };
    llm: { listProviders(): Promise<{ id: string }[]> };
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

  // 清理上一轮的结果，避免失败时读取旧文件
  for (const f of ['test-sessions', 'requests.jsonl', 'results.json', 'fatal.txt']) {
    rmSync(path.join(root, f), { recursive: true, force: true });
  }

  const req = createRequire(state.dshPkg);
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
  const results: Record<string, unknown>[] = [];

  /** cordis fiber 状态：2 为已激活。 */
  const FIBER_ACTIVE = 2;

  /** 根行与全部功能行：loader 行 id 与入口模块名。 */
  const ROWS = [
    { key: 'root', id: state.plugin, name: state.plugin },
    { key: 'presetLite', id: 'preset-lite', name: `${state.plugin}/lite-preset` },
    {
      key: 'agentOptimization',
      id: 'agent-optimization',
      name: `${state.plugin}/agent-optimization`,
    },
    {
      key: 'experienceOptimization',
      id: 'experience-optimization',
      name: `${state.plugin}/experience-optimization`,
    },
    { key: 'widgets', id: 'widgets', name: `${state.plugin}/widgets` },
    {
      key: 'officialFeatures',
      id: 'official-features',
      name: `${state.plugin}/official-features`,
    },
  ] as const;

  /** 已删除的行：loader 中不得出现。 */
  const REMOVED_ROWS = [
    'lark-super-agent',
    'sa-dispatch',
    'sa-worker',
    'slim-tool-schema',
    'better-search',
    'job-background-wait',
    'bash-instead-of-pwsh',
    'mobile-touch-ui',
    'sidebar-file-tools',
    'perf-optimization',
    'claude-skills',
    'reasoning-reset',
    'restart-button',
    'session-sweeper',
  ] as const;

  /** 运行一条用例并记录结果。 */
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
    results.push({
      label: 'ENV',
      status: 'INFO',
      dshVersion: actualDshVersion,
      node: process.version,
      platform: process.platform,
      profile: state.profile,
    });

    /** 条目 id 带组路径前缀，例如 bundle 行落在 include:<行 id>；先按完整 id 查，再按最后一段匹配。 */
    const findEntry = (id: string): LoaderEntry | undefined => {
      const entries = [...app.loader.entries()];
      return entries.find((e) => e.id === id) ?? entries.find((e) => e.id.endsWith(`:${id}`));
    };

    await check('A1 隔离环境、版本对齐、根行与功能行在 loader 中启用', async () => {
      assert.equal(actualDshVersion, expectedDshVersion, '隔离宿主版本与插件锁定版本不一致');
      assert(adapter, 'mock provider 未加载');
      const providers = await app.llm.listProviders();
      assert(
        providers.some((p) => p.id === 'mock'),
        'provider 列表缺少 mock',
      );
      const active: Record<string, string> = {};
      for (const row of ROWS) {
        const entry = findEntry(row.id);
        assert(entry, `loader 中找不到行 ${row.id}`);
        assert.equal(entry.options.name, row.name, `${row.id} 的入口模块名不符`);
        assert.equal(entry.disabled, false, `${row.id} 处于停用状态`);
        assert.equal(
          entry.fiber?.state,
          FIBER_ACTIVE,
          `${row.id} 未激活（fiber.state=${entry.fiber?.state}）`,
        );
        active[row.key] = entry.id;
      }
      return { dshVersion: actualDshVersion, active };
    });
    if (results.at(-1)?.status !== 'PASS') throw new Error('装载失败，中止后续用例');

    await check('A2 已安装产物与仓库 dist 一致', async () => {
      const installed = path.join(root, 'node_modules', state.plugin);
      const readVersion = (dir: string): string =>
        String(
          (JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as { version?: string })
            .version ?? '',
        );
      assert.equal(readVersion(installed), readVersion(state.pkgDir), '加载的版本与仓库不一致');
      const hash = (f: string): string =>
        createHash('sha256').update(readFileSync(f)).digest('hex').slice(0, 12);
      const sha = hash(path.join(installed, 'dist', 'index.mjs'));
      assert.equal(
        sha,
        hash(path.join(state.pkgDir, 'dist', 'index.mjs')),
        '加载产物与仓库 dist 不一致',
      );
      return { version: readVersion(installed), sha };
    });

    await check('A3 已删除的行不在 loader', async () => {
      const ids = [...app.loader.entries()].map((e) => e.id);
      const found = ids.filter((id) => REMOVED_ROWS.some((r) => id === r || id.endsWith(`:${r}`)));
      assert.deepEqual(found, [], `loader 中仍有已删除的行：${found.join(', ')}`);
      return { entries: ids.length };
    });

    writeFileSync(path.join(root, 'results.json'), JSON.stringify(results, null, 2), 'utf8');
    const pass = results.filter((r) => r.status === 'PASS').length;
    const fail = results.filter((r) => r.status === 'FAIL').length;
    console.log('RDT_DONE', JSON.stringify({ pass, fail }));
    if (process.env.RDT_KEEPALIVE === '1') {
      console.log('RDT_KEEPALIVE');
    } else {
      await runtime.shutdown.shutdown(fail ? 1 : 0);
    }
  } catch (err) {
    console.error(err);
    const stack = err instanceof Error ? (err.stack ?? err.message) : String(err);
    writeFileSync(path.join(root, 'fatal.txt'), stack, 'utf8');
    writeFileSync(path.join(root, 'results.json'), JSON.stringify(results, null, 2), 'utf8');
    await runtime.shutdown.shutdown(1);
  }
}

await main();
