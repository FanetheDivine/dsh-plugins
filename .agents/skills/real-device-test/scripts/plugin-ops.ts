// 真机测试共享插件安装与隔离配置工具：提供创建隔离 profile、安装插件、同步 rdt-mock 与写入 cordis.patch.yml 等基础操作。
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { type RealDeviceTestState, resolveIsolatedDshEntry, runHostCmd } from './rdt-lib.ts';

/** 将主机绝对路径转换为插件配置常用的 Linux 风格路径（如 C:\work -> /c/work）。 */
export function toLinuxPath(target: string): string {
  const forward = path.resolve(target).replace(/\\+/g, '/').replace(/\/+$/, '');
  const match = /^([A-Za-z]):(\/.*)?$/.exec(forward);
  return match?.[1] ? `/${match[1].toLowerCase()}${match[2] ?? ''}` : forward;
}

/** 读取隔离宿主中的欢迎弹窗版本号常量，读取失败时返回空字符串。 */
export function readWelcomeNoticeVersion(dshPkgPath: string): string {
  try {
    const req = createRequire(dshPkgPath);
    const onboardingDts = req
      .resolve('@deepseek-ai/dsh-client-ui-settings-models/package.json')
      .replace(/package\.json$/, 'lib/types/onboarding-copy.d.ts');
    const match = /WELCOME_NOTICE_VERSION = "([^"]+)"/.exec(readFileSync(onboardingDts, 'utf8'));
    return match?.[1] ?? '';
  } catch {
    return '';
  }
}

/** 创建隔离 profile 目录与 package.json，支持最小化 bundle 或官方 web 默认 profile。 */
export function createIsolatedProfile(options: {
  readonly isolatedDshEntry: string;
  readonly isolatedEnv: NodeJS.ProcessEnv;
  readonly profile: string;
  readonly profileDir: string;
  readonly mode?: 'minimal' | 'web';
}): void {
  const { isolatedDshEntry, isolatedEnv, profile, profileDir, mode = 'minimal' } = options;
  mkdirSync(path.dirname(profileDir), { recursive: true });
  const profilePkgPath = path.join(profileDir, 'package.json');

  if (!existsSync(profileDir)) {
    let initialized = false;
    if (mode === 'web') {
      const fromWebRes = runHostCmd(
        process.execPath,
        [isolatedDshEntry, '--profile', profile, '--from-default-profile', 'web', '--dump-config'],
        { env: isolatedEnv },
      );
      initialized = fromWebRes.status === 0 && existsSync(profilePkgPath);
    }
    if (!initialized) {
      mkdirSync(profileDir, { recursive: true });
      writeFileSync(
        profilePkgPath,
        `${JSON.stringify(
          {
            name: `dsh-profile-${profile}`,
            private: true,
            type: 'module',
            dependencies: {},
            dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } },
          },
          null,
          2,
        )}\n`,
        'utf8',
      );
    }
  }

  // 确保 Node 24 原生 ESM 能直接加载复制进 profile 的 mock-provider.ts
  if (existsSync(profilePkgPath)) {
    try {
      const doc = JSON.parse(readFileSync(profilePkgPath, 'utf8')) as Record<string, unknown>;
      if (doc.type !== 'module') {
        doc.type = 'module';
        writeFileSync(profilePkgPath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
      }
    } catch {
      // 交由后续加载报错
    }
  }
}

/** 判断插件的运行时依赖是否使用了 npm 不直接支持的 workspace: 或 catalog: 协议。 */
function hasPnpmRuntimeProtocol(pluginDir: string): boolean {
  const pkgPath = path.join(pluginDir, 'package.json');
  if (!existsSync(pkgPath)) return false;
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
    dependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
  };
  for (const bag of [pkg.dependencies, pkg.optionalDependencies]) {
    if (!bag) continue;
    for (const ver of Object.values(bag)) {
      if (ver.startsWith('workspace:') || ver.startsWith('catalog:')) return true;
    }
  }
  return false;
}

/** 将本地插件目录安装到隔离 profile；含 workspace:/catalog: 运行时依赖时先经 pnpm pack 改写协议再安装。 */
export function installPluginToProfile(options: {
  readonly isolatedDshEntry: string;
  readonly isolatedEnv: NodeJS.ProcessEnv;
  readonly profile: string;
  readonly profileDir: string;
  readonly pluginDir: string;
  readonly logFileName?: string;
}): void {
  const addLog = path.join(options.profileDir, options.logFileName ?? 'plugin-add.log');
  let targetSpec = options.pluginDir;
  let tempPackDir: string | undefined;

  try {
    if (hasPnpmRuntimeProtocol(options.pluginDir)) {
      tempPackDir = mkdtempSync(path.join(tmpdir(), 'dsh-rdt-pack-'));
      const packRes = runHostCmd('pnpm', ['pack', '--pack-destination', tempPackDir], {
        cwd: options.pluginDir,
      });
      if (packRes.status !== 0) {
        const packLog = `${packRes.stdout}\n${packRes.stderr}`;
        writeFileSync(addLog, packLog, 'utf8');
        throw new Error(
          `pnpm pack 失败 (${options.pluginDir})，日志尾部（${addLog}）：\n${packLog.split(/\r?\n/).slice(-30).join('\n')}`,
        );
      }
      const tgzName = readdirSync(tempPackDir).find((f) => f.endsWith('.tgz'));
      if (!tgzName) {
        throw new Error(`pnpm pack 未在 ${tempPackDir} 生成 .tgz 文件`);
      }
      targetSpec = path.join(tempPackDir, tgzName);
    }

    const addRes = runHostCmd(
      process.execPath,
      [options.isolatedDshEntry, 'plugin', '--profile', options.profile, 'add', targetSpec],
      { env: options.isolatedEnv },
    );
    const addLogText = `${addRes.stdout}\n${addRes.stderr}`;
    writeFileSync(addLog, addLogText, 'utf8');
    if (addRes.status !== 0) {
      const tail = addLogText.split(/\r?\n/).slice(-30).join('\n');
      throw new Error(`插件安装失败 (${options.pluginDir})，日志尾部（${addLog}）：\n${tail}`);
    }
  } finally {
    if (tempPackDir) {
      rmSync(tempPackDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    }
  }
}

/** 面向各包脚本的便捷安装封装：基于 rdt-state.json 向当前隔离 profile 安装额外本地插件。 */
export function installPluginWithState(
  state: RealDeviceTestState,
  pluginDir: string,
  logFileName?: string,
): void {
  const isolatedDshEntry = resolveIsolatedDshEntry(state.dshPkg);
  const hostBinDir = path.resolve(path.dirname(state.dshPkg), '..', '..', '.bin');
  const isolatedEnv: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${hostBinDir}${path.delimiter}${process.env.PATH ?? ''}`,
    DSH_HOME: state.dshHome,
    RDT_DSH_PKG: state.dshPkg,
  };
  installPluginToProfile({
    isolatedDshEntry,
    isolatedEnv,
    profile: state.profile,
    profileDir: state.profileDir,
    pluginDir,
    ...(logFileName ? { logFileName } : {}),
  });
}

/** 按预设配置生成 agent-preset-registry 隔离补丁行。 */
export function buildPresetRegistryPatchLines(options?: {
  readonly defaultPreset?: string;
  readonly legacyPresetsEnabled?: boolean;
}): string[] {
  const defaultPreset = options?.defaultPreset?.trim() ?? '';
  const legacyEnabled =
    options?.legacyPresetsEnabled ?? (defaultPreset === 'standard' ? true : undefined);
  if (!defaultPreset && legacyEnabled === undefined) return [];
  const lines = ['- id: agent-preset-registry', '  config:'];
  if (defaultPreset) lines.push(`    default: ${JSON.stringify(defaultPreset)}`);
  if (legacyEnabled !== undefined) lines.push(`    legacyEnabled: ${String(legacyEnabled)}`);
  return lines;
}

/** 隔离 profile 内独立 rdt-mock 目录与脚本路径。 */
export interface MockPluginPaths {
  readonly mockDir: string;
  readonly providerPath: string;
  readonly directivePath: string;
}

/** 同步 rdt-mock 源文件所需的参数。 */
export interface SyncMockFilesOptions {
  readonly profileDir: string;
  readonly mockProviderSrc: string;
  readonly mockDirectiveSrc: string;
}

/** 返回隔离 profile 下供 Cordis HMR 单独监听的 rdt-mock 目录与文件路径。 */
export function resolveMockPluginPaths(profileDir: string): MockPluginPaths {
  const mockDir = path.join(profileDir, 'rdt-mock');
  return {
    mockDir,
    providerPath: path.join(mockDir, 'mock-provider.ts'),
    directivePath: path.join(mockDir, 'mock-directive.ts'),
  };
}

/** 将最新 mock-provider.ts 与 mock-directive.ts 同步到隔离 profile 的 rdt-mock 子目录，供 HMR 热重载。 */
export function syncMockFiles(options: SyncMockFilesOptions): MockPluginPaths {
  if (!existsSync(options.mockProviderSrc)) {
    throw new Error(`错误：mock-provider 源文件不存在 (${options.mockProviderSrc})`);
  }
  if (!existsSync(options.mockDirectiveSrc)) {
    throw new Error(`错误：mock-directive 源文件不存在 (${options.mockDirectiveSrc})`);
  }
  const targets = resolveMockPluginPaths(options.profileDir);
  mkdirSync(targets.mockDir, { recursive: true });
  const providerCode = readFileSync(options.mockProviderSrc, 'utf8').replaceAll(
    "'../../../.agents/skills/real-device-test/scripts/mock-directive.ts'",
    "'./mock-directive.ts'",
  );
  copyFileSync(options.mockDirectiveSrc, targets.directivePath);
  writeFileSync(targets.providerPath, providerCode, 'utf8');
  return targets;
}

/** 写入或叠加隔离 profile 的 cordis.patch.yml。 */
export function writeIsolationCordisPatch(options: {
  readonly patchFile: string;
  readonly profileDir: string;
  readonly hmrRoots: readonly string[];
  readonly welcome: string;
  readonly pluginLines?: readonly string[];
  readonly defaultPreset?: string;
  readonly legacyPresetsEnabled?: boolean;
  readonly preserveExisting?: boolean;
}): void {
  const q = (s: string): string => JSON.stringify(s);
  const slash = (p: string): string => p.replace(/\\/g, '/');
  const mockPaths = resolveMockPluginPaths(options.profileDir);

  mkdirSync(path.dirname(options.patchFile), { recursive: true });
  let existing = '';
  if (options.preserveExisting && existsSync(options.patchFile)) {
    existing = readFileSync(options.patchFile, 'utf8')
      .replace(/\n?# RDT_ISOLATION_BEGIN[\s\S]*?# RDT_ISOLATION_END\n?/g, '')
      .trim();
    if (existing === '[]') existing = '';
  }

  const presetLines = buildPresetRegistryPatchLines({
    ...(options.defaultPreset ? { defaultPreset: options.defaultPreset } : {}),
    ...(options.legacyPresetsEnabled !== undefined
      ? { legacyPresetsEnabled: options.legacyPresetsEnabled }
      : {}),
  });
  const uniqueHmrRoots = [
    ...new Set([...options.hmrRoots, mockPaths.mockDir].map((r) => slash(r))),
  ];
  const hmrList = uniqueHmrRoots.map((r) => q(r)).join(', ');
  const lines = [
    '# RDT_ISOLATION_BEGIN',
    '# 真机测试隔离配置：停用真实模型，会话与存储写入独立 profile 目录，mock provider 由末尾 insert 加载。',
    ...(options.pluginLines ?? []),
    ...presetLines,
    '- id: hmr',
    '  config:',
    `    root: [${hmrList}]`,
    '- id: agent-default-model',
    '  config:',
    '    provider: mock',
    '    model: mock-model',
    '- id: llm-deepseek',
    '  disabled: true',
    '- id: llm-deepseek-account',
    '  disabled: true',
    '- id: llm-pi-ai',
    '  disabled: true',
    '- id: session-title-llm',
    '  disabled: true',
    '- id: session-persistence-jsonl',
    '  config:',
    `    root: ${q(slash(path.join(options.profileDir, 'test-sessions')))}`,
    '    compression: none',
    '- id: storage-json',
    '  config:',
    `    root: ${q(slash(path.join(options.profileDir, 'test-storage')))}`,
    '- id: credentials',
    '  config:',
    `    path: ${q(slash(path.join(options.profileDir, 'test-credentials.yaml')))}`,
  ];

  if (options.welcome) {
    lines.push(
      '- id: ui-settings-general',
      '  config:',
      `    welcomeNoticeVersion: ${q(options.welcome)}`,
    );
  }

  const mockUrl = pathToFileURL(path.resolve(mockPaths.providerPath)).href;
  lines.push(
    '- insert:',
    '    - id: rdt-mock',
    `      name: ${q(mockUrl)}`,
    '# RDT_ISOLATION_END',
    '',
  );

  const prefix = existing ? `${existing}\n` : '';
  writeFileSync(options.patchFile, prefix + lines.join('\n'), 'utf8');
}
