#!/usr/bin/env node
// 搭建四重隔离真机测试环境并写入本轮独立状态 JSON 文件：基础脚本全仓一致，各包通过 packages/<pkg>/rdt/env-config.ts 声明差异化环境配置。
import { randomBytes } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  createIsolatedProfile,
  installPluginToProfile,
  readWelcomeNoticeVersion,
  writeIsolationCordisPatch,
} from './plugin-ops.ts';
import {
  assertIsolationInvariants,
  assertValidProfileName,
  formatProfileName,
  type RealDeviceTestState,
  readWorkspaceCatalog,
  resolveIsolatedDshEntry,
  resolveLockedDshVersion,
  resolveRealPathWithAncestors,
  resolveWorkspacePackage,
  runHostCmd,
  toSlashPath,
  writeRdtState,
} from './rdt-lib.ts';
import { registerWorkspace } from './register-workspace.ts';

/** 各包可选导出的环境定制配置结构（packages/<pkg>/rdt/env-config.ts）。 */
export interface RdtEnvCustomization {
  readonly profileMode?: 'minimal' | 'web';
  readonly preserveExistingPatch?: boolean;
  readonly defaultPreset?: string;
  readonly legacyPresetsEnabled?: boolean;
  readonly extraPlugins?: readonly string[];
  readonly cordisPatchLines?: readonly string[];
  readonly extraHmrRoots?: readonly string[];
  readonly extraEnv?: Record<string, string>;
  readonly mockProviderPath?: string;
  readonly mockDirectivePath?: string;
  readonly seedWorkspace?: (ctx: {
    readonly workspace: string;
    readonly dshHome: string;
    readonly profileDir: string;
    readonly pkgDir: string;
    readonly repo: string;
  }) => void | Promise<void>;
}

const HELP = [
  '搭建完全隔离的真机测试环境，并在隔离运行目录写入 rdt-state.json（并发安全）。',
  '用法:',
  '  node .agents/skills/real-device-test/scripts/setup-env.ts --pkg <短名|包名> [--json] [--profile <名称>] [--state <路径>]',
].join('\n');

function makeLogger(jsonMode: boolean): (msg: string) => void {
  return (msg: string): void => {
    const stream = jsonMode ? process.stderr : process.stdout;
    stream.write(`${msg}\n`);
  };
}

function isValidIsolatedHost(dshPkg: string, pinnedMarker: string, want: string): boolean {
  if (!existsSync(pinnedMarker) || !existsSync(dshPkg)) return false;
  try {
    const entry = resolveIsolatedDshEntry(dshPkg);
    const verRes = runHostCmd(process.execPath, [entry, '--version']);
    return verRes.status === 0 && verRes.stdout.trim() === want;
  } catch {
    return false;
  }
}

function renameDirWithRetry(src: string, dest: string): void {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      renameSync(src, dest);
      return;
    } catch (err) {
      lastErr = err;
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150 * (attempt + 1));
    }
  }
  throw lastErr;
}

/** 尝试加载目标包的 `rdt/env-config.ts` 环境定制钩子。 */
async function loadPackageEnvCustomization(params: {
  readonly pkgDir: string;
  readonly pkgName: string;
  readonly pkgShort: string;
  readonly repo: string;
  readonly workspace: string;
  readonly profileDir: string;
}): Promise<RdtEnvCustomization> {
  const hookPath = path.join(params.pkgDir, 'rdt', 'env-config.ts');
  if (!existsSync(hookPath)) return {};
  const mod = (await import(pathToFileURL(hookPath).href)) as {
    configureRdtEnv?: (ctx: typeof params) => RdtEnvCustomization | Promise<RdtEnvCustomization>;
  };
  if (typeof mod.configureRdtEnv !== 'function') return {};
  return await mod.configureRdtEnv(params);
}

async function main(): Promise<void> {
  let jsonMode = false;
  let profileOpt = '';
  let stateOpt = '';
  let pkgOpt = '';
  const positional: string[] = [];

  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--json') {
      jsonMode = true;
    } else if (arg === '--pkg') {
      const value = args[i + 1];
      if (!value) {
        process.stderr.write('错误：--pkg 需要参数\n');
        process.exit(1);
      }
      pkgOpt = value;
      i += 1;
    } else if (arg === '--profile') {
      const value = args[i + 1];
      if (!value) {
        process.stderr.write('错误：--profile 需要参数\n');
        process.exit(1);
      }
      profileOpt = value;
      i += 1;
    } else if (arg === '--state') {
      const value = args[i + 1];
      if (!value) {
        process.stderr.write('错误：--state 需要参数\n');
        process.exit(1);
      }
      stateOpt = value;
      i += 1;
    } else if (arg === '-h' || arg === '--help') {
      process.stdout.write(`${HELP}\n`);
      return;
    } else if (arg === '--') {
      positional.push(...args.slice(i + 1));
      break;
    } else if (arg.startsWith('-')) {
      process.stderr.write(`错误：未知参数 ${arg}（使用 --help 查看用法）\n`);
      process.exit(1);
    } else {
      positional.push(arg);
    }
  }

  const log = makeLogger(jsonMode);
  const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
  const repo = resolveRealPathWithAncestors(path.resolve(scriptsDir, '../../../..'));
  const selector = pkgOpt || positional[0] || '';
  if (!selector) {
    process.stderr.write('错误：请通过 --pkg <短名|包名> 指定目标插件包\n');
    process.exit(1);
  }

  const resolvedPkg = resolveWorkspacePackage(repo, selector);
  const { pkgDir, pkgShort, pkgName: plugin, manifest } = resolvedPkg;

  const randomHex = randomBytes(2).toString('hex');
  const profile = profileOpt || positional[1] || formatProfileName(new Date(), randomHex);
  assertValidProfileName(profile);

  const gitCommonRes = runHostCmd('git', ['-C', repo, 'rev-parse', '--git-common-dir']);
  const primaryRepo =
    gitCommonRes.status === 0 && gitCommonRes.stdout.trim()
      ? resolveRealPathWithAncestors(path.dirname(path.resolve(repo, gitCommonRes.stdout.trim())))
      : '';

  const tmpRoot = resolveRealPathWithAncestors(tmpdir());
  const hostCache = process.env.RDT_HOST_CACHE
    ? resolveRealPathWithAncestors(process.env.RDT_HOST_CACHE)
    : path.join(tmpRoot, 'dsh-rdt-host');
  const runRoot = process.env.RDT_RUN_ROOT
    ? resolveRealPathWithAncestors(process.env.RDT_RUN_ROOT)
    : path.join(tmpRoot, 'dsh-rdt-runs', profile);

  const dshHome = path.join(runRoot, 'dsh-home');
  const profileDir = path.join(dshHome, 'profiles', profile);
  const workspace = path.join(runRoot, 'test-workspace');
  const stateFile = stateOpt
    ? resolveRealPathWithAncestors(stateOpt)
    : path.join(runRoot, 'rdt-state.json');

  assertIsolationInvariants({
    dshHome,
    repo,
    workspace,
    hostCache,
    primaryRepo,
    homeDir: resolveRealPathWithAncestors(homedir()),
  });

  const custom = await loadPackageEnvCustomization({
    pkgDir,
    pkgName: plugin,
    pkgShort,
    repo,
    workspace,
    profileDir,
  });

  log(`== 1/6 解析 ${plugin} 锁定 dsh 版本并准备隔离宿主`);
  const catalog = readWorkspaceCatalog(repo);
  const want = resolveLockedDshVersion(manifest, catalog);
  if (process.env.RDT_DSH_VERSION && process.env.RDT_DSH_VERSION !== want) {
    process.stderr.write(
      `错误：RDT_DSH_VERSION (${process.env.RDT_DSH_VERSION}) 与插件锁定版本 (${want}) 不一致\n`,
    );
    process.exit(1);
  }

  const localHost = path.join(hostCache, `dsh-${want}`);
  const dshPkg = path.join(localHost, 'node_modules', '@deepseek-ai', 'dsh', 'package.json');
  const pinnedMarker = path.join(localHost, '.rdt-pinned');

  if (!isValidIsolatedHost(dshPkg, pinnedMarker, want)) {
    log(`安装隔离宿主 @deepseek-ai/dsh@${want} 到 ${localHost}`);
    const timeRes = runHostCmd('npm', ['view', `@deepseek-ai/dsh@${want}`, 'time', '--json']);
    if (timeRes.status !== 0) {
      process.stderr.write(`查询宿主发布时间失败：${timeRes.stderr}\n`);
      process.exit(1);
    }
    const timeMap = JSON.parse(timeRes.stdout) as Record<string, unknown>;
    const publishedAt = typeof timeMap[want] === 'string' ? timeMap[want] : '';
    const publishedMs = publishedAt ? new Date(publishedAt).getTime() : Number.NaN;
    if (!Number.isFinite(publishedMs)) {
      process.stderr.write(`无法解析 @deepseek-ai/dsh@${want} 的发布时间\n`);
      process.exit(1);
    }
    const before = new Date(publishedMs + 15 * 60_000).toISOString();

    mkdirSync(hostCache, { recursive: true });
    const stagingDir = path.join(hostCache, `dsh-${want}.staging-${process.pid}-${randomHex}`);
    mkdirSync(stagingDir, { recursive: true });
    const installLog = path.join(stagingDir, 'install.log');
    const initRes = runHostCmd('npm', ['init', '-y'], { cwd: stagingDir });
    const instRes =
      initRes.status === 0
        ? runHostCmd(
            'npm',
            [
              'i',
              '--no-audit',
              '--no-fund',
              '--loglevel=error',
              `--before=${before}`,
              `@deepseek-ai/dsh@${want}`,
            ],
            { cwd: stagingDir },
          )
        : initRes;
    const logContent = `${initRes.stdout}\n${initRes.stderr}\n${instRes.stdout}\n${instRes.stderr}`;
    writeFileSync(installLog, logContent, 'utf8');
    if (instRes.status !== 0) {
      process.stderr.write(`隔离宿主安装失败，日志尾部（${installLog}）：\n`);
      process.stderr.write(`${logContent.split(/\r?\n/).slice(-30).join('\n')}\n`);
      process.exit(1);
    }
    writeFileSync(path.join(stagingDir, '.rdt-pinned'), `${before}\n`, 'utf8');

    if (isValidIsolatedHost(dshPkg, pinnedMarker, want)) {
      rmSync(stagingDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    } else {
      if (existsSync(localHost) && !isValidIsolatedHost(dshPkg, pinnedMarker, want)) {
        const trashDir = path.join(hostCache, `dsh-${want}.trash-${process.pid}-${randomHex}`);
        try {
          renameDirWithRetry(localHost, trashDir);
          rmSync(trashDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
        } catch {
          // 忽略并发清理冲突
        }
      }
      if (isValidIsolatedHost(dshPkg, pinnedMarker, want)) {
        rmSync(stagingDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
      } else {
        try {
          renameDirWithRetry(stagingDir, localHost);
        } catch {
          rmSync(stagingDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
          if (!isValidIsolatedHost(dshPkg, pinnedMarker, want)) {
            process.stderr.write(`错误：发布隔离宿主缓存失败 (${localHost})\n`);
            process.exit(1);
          }
        }
      }
    }
  }

  const isolatedDshEntry = resolveIsolatedDshEntry(dshPkg);
  const isolatedEnv: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${path.join(localHost, 'node_modules', '.bin')}${path.delimiter}${process.env.PATH ?? ''}`,
    DSH_HOME: dshHome,
    RDT_DSH_PKG: dshPkg,
  };
  const verCheck = runHostCmd(process.execPath, [isolatedDshEntry, '--version'], {
    env: isolatedEnv,
  });
  const have = verCheck.stdout.trim();
  if (verCheck.status !== 0 || have !== want) {
    process.stderr.write(`隔离宿主版本为 ${have || 'unknown'}，期望 ${want}\n`);
    process.exit(1);
  }
  log(`隔离宿主就绪：dsh ${have}（DSH_HOME=${dshHome}）`);

  log('== 2/6 检查目标包与前置依赖 dist 产物');
  const extraResolved = (custom.extraPlugins ?? []).map((dep) =>
    resolveWorkspacePackage(repo, dep),
  );
  for (const target of [...extraResolved, resolvedPkg]) {
    if (!existsSync(path.join(target.pkgDir, 'dist', 'index.mjs'))) {
      process.stderr.write(
        `缺少 ${target.pkgShort}/dist/index.mjs，请先运行 pnpm --filter ${target.pkgName} build\n`,
      );
      process.exit(1);
    }
  }

  log(`== 3/6 创建独立隔离 profile (${profile})`);
  createIsolatedProfile({
    isolatedDshEntry,
    isolatedEnv,
    profile,
    profileDir,
    ...(custom.profileMode ? { mode: custom.profileMode } : {}),
  });

  log('== 4/6 安装目标插件及前置 workspace 插件到隔离 profile');
  for (const dep of extraResolved) {
    log(`  安装前置插件：${dep.pkgName}`);
    installPluginToProfile({
      isolatedDshEntry,
      isolatedEnv,
      profile,
      profileDir,
      pluginDir: dep.pkgDir,
      logFileName: `plugin-add-${dep.pkgShort}.log`,
    });
  }
  installPluginToProfile({
    isolatedDshEntry,
    isolatedEnv,
    profile,
    profileDir,
    pluginDir: pkgDir,
  });

  log('== 5/6 写入隔离配置并复制 mock provider');
  const welcome = readWelcomeNoticeVersion(dshPkg);
  const hmrRoots = [
    path.join(pkgDir, 'dist'),
    ...extraResolved.map((d) => path.join(d.pkgDir, 'dist')),
    ...(custom.extraHmrRoots ?? []),
  ];
  writeIsolationCordisPatch({
    patchFile: path.join(profileDir, 'cordis.patch.yml'),
    profileDir,
    hmrRoots,
    welcome,
    ...(custom.cordisPatchLines ? { pluginLines: custom.cordisPatchLines } : {}),
    ...(custom.defaultPreset ? { defaultPreset: custom.defaultPreset } : {}),
    ...(custom.legacyPresetsEnabled !== undefined
      ? { legacyPresetsEnabled: custom.legacyPresetsEnabled }
      : {}),
    ...(custom.preserveExistingPatch ? { preserveExisting: true } : {}),
  });

  mkdirSync(path.join(profileDir, 'test-sessions'), { recursive: true });
  mkdirSync(path.join(profileDir, 'test-storage'), { recursive: true });
  mkdirSync(path.join(profileDir, 'shots'), { recursive: true });

  const mockProviderSrc = custom.mockProviderPath ?? path.join(scriptsDir, 'mock-provider.ts');
  const mockDirectiveSrc = custom.mockDirectivePath ?? path.join(scriptsDir, 'mock-directive.ts');
  const providerCode = readFileSync(mockProviderSrc, 'utf8').replaceAll(
    "'../../../.agents/skills/real-device-test/scripts/mock-directive.ts'",
    "'./mock-directive.ts'",
  );
  writeFileSync(path.join(profileDir, 'mock-provider.ts'), providerCode, 'utf8');
  copyFileSync(mockDirectiveSrc, path.join(profileDir, 'mock-directive.ts'));

  log('== 6/6 创建并注册专用隔离测试工作区');
  rmSync(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  mkdirSync(path.join(workspace, 'notes'), { recursive: true });
  writeFileSync(
    path.join(workspace, 'README.md'),
    `# Real Device Test Workspace\n\nIsolated sample workspace for ${plugin} end-to-end verification.\n`,
    'utf8',
  );
  writeFileSync(
    path.join(workspace, 'notes', 'hello.txt'),
    'isolated workspace sample text\n',
    'utf8',
  );
  if (custom.seedWorkspace) {
    await custom.seedWorkspace({ workspace, dshHome, profileDir, pkgDir, repo });
  }

  const reg = registerWorkspace({ profileDir, workspace, repo, primaryRepo });
  log(`已注册隔离测试工作区 ${reg.workspaceId} ${reg.storedPath}，包含 ${reg.sessionCount} 个会话`);

  const state: RealDeviceTestState = {
    version: 1,
    profile,
    runRoot,
    dshHome,
    hostCache,
    dshPkg,
    dshVersion: want,
    profileDir,
    repo,
    pkgDir,
    pkgShort,
    primaryRepo,
    workspace,
    plugin,
    ...(extraResolved.length > 0 ? { extraPlugins: extraResolved.map((d) => d.pkgName) } : {}),
    ...(custom.extraEnv && Object.keys(custom.extraEnv).length > 0
      ? { extraEnv: custom.extraEnv }
      : {}),
  };
  writeRdtState(stateFile, state);

  const displayStateFile = toSlashPath(stateFile);
  if (jsonMode) {
    process.stdout.write(`${JSON.stringify({ stateFile: displayStateFile, ...state })}\n`);
    return;
  }

  const useProfileFlag = !stateOpt && !process.env.RDT_RUN_ROOT;
  const targetFlag = useProfileFlag ? `--profile ${profile}` : `--state "${displayStateFile}"`;
  process.stdout.write(
    `\n隔离环境就绪（${plugin}）。\nPROFILE=${profile}\nSTATE_FILE=${displayStateFile}\n依次执行：\n`,
  );
  process.stdout.write(
    `  node .agents/skills/real-device-test/scripts/run-test.ts ${targetFlag}\n`,
  );
  process.stdout.write(`  node .agents/skills/real-device-test/scripts/gui-up.ts ${targetFlag}\n`);
  process.stdout.write(
    `  node .agents/skills/real-device-test/scripts/browser-test.ts ${targetFlag}\n`,
  );
  process.stdout.write('审查完成后停止并清理：\n');
  process.stdout.write(
    `  node .agents/skills/real-device-test/scripts/gui-down.ts ${targetFlag} --clean\n`,
  );
}

await main();
