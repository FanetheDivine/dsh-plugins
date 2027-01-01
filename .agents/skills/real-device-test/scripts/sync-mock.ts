#!/usr/bin/env node
// 真机测试 mock 模型热同步脚本：同步最新 mock-provider.ts 与 mock-directive.ts 到隔离 profile 的 rdt-mock 目录，触发 Cordis HMR 仅热重载 rdt-mock 插件而不重启 GUI。
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { syncMockFiles } from './plugin-ops.ts';
import {
  assertIsolationInvariants,
  type RealDeviceTestState,
  readRdtState,
  resolveStateTarget,
  toSlashPath,
  writeRdtState,
} from './rdt-lib.ts';

const HELP = [
  '同步最新 mock-provider.ts 与 mock-directive.ts 到隔离 profile 的 rdt-mock 目录，触发宿主 HMR 仅热重载 mock 模型而不重启 GUI。',
  '用法: node .agents/skills/real-device-test/scripts/sync-mock.ts [--profile <名称> | --state <路径>] [--json]',
].join('\n');

/** 当状态文件缺少 mock 源路径时，按目标包 env-config.ts 或共享基础脚本回退解析。 */
async function resolveMockSources(
  state: RealDeviceTestState,
  scriptsDir: string,
): Promise<{ readonly mockProviderSrc: string; readonly mockDirectiveSrc: string }> {
  let mockProviderSrc = state.mockProviderSrc;
  let mockDirectiveSrc = state.mockDirectiveSrc;
  if (!mockProviderSrc || !mockDirectiveSrc) {
    const hookPath = path.join(state.pkgDir, 'rdt', 'env-config.ts');
    if (existsSync(hookPath)) {
      const mod = (await import(pathToFileURL(hookPath).href)) as {
        configureRdtEnv?: (ctx: {
          readonly pkgDir: string;
          readonly pkgName: string;
          readonly pkgShort: string;
          readonly repo: string;
          readonly workspace: string;
          readonly profileDir: string;
        }) =>
          | { readonly mockProviderPath?: string; readonly mockDirectivePath?: string }
          | Promise<{ readonly mockProviderPath?: string; readonly mockDirectivePath?: string }>;
      };
      if (typeof mod.configureRdtEnv === 'function') {
        const custom = await mod.configureRdtEnv({
          pkgDir: state.pkgDir,
          pkgName: state.plugin,
          pkgShort: state.pkgShort,
          repo: state.repo,
          workspace: state.workspace,
          profileDir: state.profileDir,
        });
        mockProviderSrc ??= custom.mockProviderPath;
        mockDirectiveSrc ??= custom.mockDirectivePath;
      }
    }
  }
  return {
    mockProviderSrc: mockProviderSrc ?? path.join(scriptsDir, 'mock-provider.ts'),
    mockDirectiveSrc: mockDirectiveSrc ?? path.join(scriptsDir, 'mock-directive.ts'),
  };
}

/** 解析参数并同步 rdt-mock 文件。 */
async function main(): Promise<void> {
  let stateOpt: string | undefined;
  let profileOpt: string | undefined;
  let jsonMode = false;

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
    } else if (arg === '--json') {
      jsonMode = true;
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

  const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
  const sources = await resolveMockSources(state, scriptsDir);
  const synced = syncMockFiles({
    profileDir: state.profileDir,
    mockProviderSrc: sources.mockProviderSrc,
    mockDirectiveSrc: sources.mockDirectiveSrc,
  });

  if (
    state.mockProviderSrc !== sources.mockProviderSrc ||
    state.mockDirectiveSrc !== sources.mockDirectiveSrc
  ) {
    writeRdtState(stateFile, {
      ...state,
      mockProviderSrc: sources.mockProviderSrc,
      mockDirectiveSrc: sources.mockDirectiveSrc,
    });
  }

  const output = {
    stateFile: toSlashPath(stateFile),
    profile: state.profile,
    mockDir: toSlashPath(synced.mockDir),
    mockProviderSrc: toSlashPath(sources.mockProviderSrc),
    mockDirectiveSrc: toSlashPath(sources.mockDirectiveSrc),
    ...(state.guiPid !== undefined ? { guiPid: state.guiPid } : {}),
    ...(state.guiUrl ? { guiUrl: state.guiUrl } : {}),
  };

  if (jsonMode) {
    process.stdout.write(`${JSON.stringify(output)}\n`);
    return;
  }
  const guiNote =
    state.guiPid !== undefined && state.guiUrl
      ? `（GUI 保持运行：pid=${String(state.guiPid)} url=${state.guiUrl}）`
      : '';
  process.stdout.write(
    `已同步 rdt-mock 至 ${output.mockDir}，宿主 HMR 将仅热重载 mock 模型${guiNote}\n`,
  );
}

await main();
