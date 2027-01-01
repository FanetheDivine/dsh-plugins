#!/usr/bin/env node
// Changesets 拓扑批量发布脚本：按 workspace 依赖顺序过滤已发布版本、执行 full-check、pnpm pack 协议校验、OIDC npm publish 与 changeset tag。
import { type StdioOptions, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { discoverWorkspacePackages, type WorkspacePackage } from './affected.ts';
import { isVersionPublished } from './publish-guard.ts';

/** 可发布的公开 workspace 包元数据。 */
export interface PublishablePackage {
  readonly dir: string;
  readonly name: string;
  readonly version: string;
  readonly workspaceDeps: readonly string[];
}

/** 批量发布执行计划。 */
export interface PublishTargetsPlan {
  readonly toPublish: PublishablePackage[];
  readonly skipped: PublishablePackage[];
}

const DEP_FIELDS = [
  'dependencies',
  'optionalDependencies',
  'peerDependencies',
  'devDependencies',
] as const;

const HELP = [
  '按 workspace 依赖拓扑顺序批量校验、打包并通过 npm OIDC 发布未上线版本，随后执行 changeset tag。',
  '用法:',
  '  node scripts/changeset-publish.ts [--dry-run] [-h | --help]',
].join('\n');

/** 过滤私有包并按 workspace 内部依赖进行稳定 Kahn 拓扑排序（上游包优先）。 */
export function sortPublishOrder(
  workspacePackages: readonly WorkspacePackage[],
): PublishablePackage[] {
  const privateNames = new Set(
    workspacePackages.filter((pkg) => pkg.private).map((pkg) => pkg.name),
  );
  const publicList: PublishablePackage[] = [];

  for (const pkg of workspacePackages) {
    if (pkg.private) continue;
    if (!pkg.version) {
      throw new Error(`公开包 ${pkg.name} 缺少合法的 version 字段`);
    }
    for (const dep of pkg.workspaceDeps) {
      if (privateNames.has(dep)) {
        throw new Error(`公开包 ${pkg.name} 依赖了私有 workspace 包 ${dep}`);
      }
    }
    publicList.push({
      dir: pkg.dir,
      name: pkg.name,
      version: pkg.version,
      workspaceDeps: pkg.workspaceDeps,
    });
  }

  const byName = new Map(publicList.map((pkg) => [pkg.name, pkg]));
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const pkg of publicList) {
    const internalDeps = pkg.workspaceDeps.filter((dep) => byName.has(dep));
    inDegree.set(pkg.name, internalDeps.length);
    for (const dep of internalDeps) {
      const list = dependents.get(dep) ?? [];
      list.push(pkg.name);
      dependents.set(dep, list);
    }
  }

  const ready = publicList
    .filter((pkg) => (inDegree.get(pkg.name) ?? 0) === 0)
    .map((pkg) => pkg.name)
    .sort((a, b) => a.localeCompare(b));

  const ordered: PublishablePackage[] = [];
  while (ready.length > 0) {
    const current = ready.shift();
    if (!current) break;
    const pkg = byName.get(current);
    if (pkg) ordered.push(pkg);

    for (const next of dependents.get(current) ?? []) {
      const nextDegree = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, nextDegree);
      if (nextDegree === 0) {
        ready.push(next);
        ready.sort((a, b) => a.localeCompare(b));
      }
    }
  }

  if (ordered.length !== publicList.length) {
    const remaining = publicList
      .filter((pkg) => !ordered.some((done) => done.name === pkg.name))
      .map((pkg) => pkg.name);
    throw new Error(`检测到 workspace 循环依赖: ${remaining.join(', ')}`);
  }

  return ordered;
}

/** 校验 tarball 内的 package.json 不含未解析的 workspace: 或 catalog: 协议。 */
export function assertResolvedTarballManifest(manifestJson: string, pkgName?: string): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(manifestJson);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`tarball manifest 不是合法 JSON: ${msg}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('tarball manifest 必须是 JSON 对象');
  }
  const manifest = parsed as Record<string, unknown>;
  const label = pkgName ? `${pkgName} ` : '';

  for (const field of DEP_FIELDS) {
    const map = manifest[field];
    if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
    for (const [dep, spec] of Object.entries(map as Record<string, unknown>)) {
      if (typeof spec !== 'string') continue;
      if (spec.startsWith('workspace:') || spec.startsWith('catalog:')) {
        throw new Error(`${label}tarball manifest 仍包含未解析协议 ${field}.${dep}=${spec}`);
      }
    }
  }
}

/** 校验 npm 版本满足 OIDC Trusted Publishing 最低要求（>= 11.5.1）。 */
export function isSupportedNpmVersion(version: string): boolean {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (!match?.[1] || !match[2] || !match[3]) return false;
  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  const patch = Number.parseInt(match[3], 10);
  return major > 11 || (major === 11 && (minor > 5 || (minor === 5 && patch >= 1)));
}

/** 保持拓扑顺序将公开包拆分为待发布与已上线跳过两组。 */
export async function planPublishTargets(
  packages: readonly PublishablePackage[],
  isPublishedFn: (name: string, version: string) => Promise<boolean>,
): Promise<PublishTargetsPlan> {
  const toPublish: PublishablePackage[] = [];
  const skipped: PublishablePackage[] = [];

  for (const pkg of packages) {
    const exists = await isPublishedFn(pkg.name, pkg.version);
    if (exists) {
      skipped.push(pkg);
    } else {
      toPublish.push(pkg);
    }
  }

  return { toPublish, skipped };
}

/** 跨平台执行子命令，失败时抛出包含输出尾部的明确错误。 */
function runCommand(
  command: string,
  args: readonly string[],
  cwd: string,
  options: { readonly inheritStdio?: boolean } = {},
): string {
  const isWinCmd = process.platform === 'win32' && (command === 'pnpm' || command === 'npm');
  const stdio: StdioOptions = options.inheritStdio ? 'inherit' : ['ignore', 'pipe', 'pipe'];
  const res = isWinCmd
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', [command, ...args].join(' ')], {
        cwd,
        encoding: 'utf8',
        stdio,
      })
    : spawnSync(command, [...args], {
        cwd,
        encoding: 'utf8',
        stdio,
      });

  if (res.status !== 0) {
    const combined = `${res.stdout ?? ''}\n${res.stderr ?? ''}`.trim();
    const tail = combined.split(/\r?\n/).slice(-30).join('\n');
    throw new Error(`命令失败：${command} ${args.join(' ')}${tail ? `\n${tail}` : ''}`);
  }
  return res.stdout ?? '';
}

/** 校验并打包单个公开包，必要时通过 npm OIDC 发布 tarball。 */
function verifyPackAndPublish(repoRoot: string, pkg: PublishablePackage, dryRun: boolean): void {
  if (pkg.workspaceDeps.length > 0) {
    runCommand('pnpm', ['--filter', `${pkg.name}^...`, 'build'], repoRoot);
  }
  runCommand('pnpm', ['--filter', pkg.name, 'full-check'], repoRoot);

  const packDir = mkdtempSync(path.join(tmpdir(), `dsh-pack-${pkg.dir}-`));
  try {
    runCommand('pnpm', ['--filter', pkg.name, 'pack', '--pack-destination', packDir], repoRoot);
    const tgzName = readdirSync(packDir).find((file) => file.endsWith('.tgz'));
    if (!tgzName) {
      throw new Error(`未在临时目录找到 ${pkg.name} 的打包产物 .tgz`);
    }
    const tgzPath = path.join(packDir, tgzName);
    const manifestJson = runCommand('tar', ['-xOzf', tgzPath, 'package/package.json'], repoRoot);
    assertResolvedTarballManifest(manifestJson, pkg.name);

    if (dryRun) {
      process.stdout.write(
        `[changeset-publish] [dry-run] 已通过校验与协议断言: ${pkg.name}@${pkg.version}\n`,
      );
      return;
    }

    runCommand('npm', ['publish', tgzPath], repoRoot, { inheritStdio: true });
    process.stdout.write(`[changeset-publish] 已发布: ${pkg.name}@${pkg.version}\n`);
  } finally {
    rmSync(packDir, { recursive: true, force: true });
  }
}

/** 判断当前模块是否作为 CLI 主入口直接执行。 */
function isMainEntry(metaUrl: string): boolean {
  const invoked = process.argv[1];
  if (!invoked) return false;
  const norm = (target: string): string => {
    let resolved: string;
    try {
      resolved = realpathSync.native(target);
    } catch {
      resolved = path.resolve(target);
    }
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return norm(invoked) === norm(fileURLToPath(metaUrl));
}

async function main(): Promise<void> {
  let dryRun = false;

  for (const arg of process.argv.slice(2)) {
    if (arg === '-h' || arg === '--help') {
      process.stdout.write(`${HELP}\n`);
      return;
    }
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--') {
      continue;
    } else {
      process.stderr.write(`ERROR: [changeset-publish] 未知参数: ${arg}\n`);
      process.exit(1);
    }
  }

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const workspacePackages = discoverWorkspacePackages(repoRoot);
  const ordered = sortPublishOrder(workspacePackages);
  const { toPublish, skipped } = await planPublishTargets(ordered, isVersionPublished);

  for (const pkg of skipped) {
    process.stdout.write(`[changeset-publish] 跳过已发布版本: ${pkg.name}@${pkg.version}\n`);
  }

  if (toPublish.length === 0) {
    process.stdout.write('[changeset-publish] 所有公开包当前版本均已上线，跳过发布\n');
    return;
  }

  if (!dryRun) {
    const npmVer = runCommand('npm', ['--version'], repoRoot).trim();
    if (!isSupportedNpmVersion(npmVer)) {
      throw new Error(`OIDC trusted publishing 需要 npm >= 11.5.1，当前为 ${npmVer}`);
    }
  }

  for (let i = 0; i < toPublish.length; i += 1) {
    const pkg = toPublish[i];
    if (!pkg) continue;
    process.stdout.write(
      `[changeset-publish] ${i + 1}/${toPublish.length} 校验并打包 ${pkg.name}@${pkg.version}...\n`,
    );
    verifyPackAndPublish(repoRoot, pkg, dryRun);
  }

  if (!dryRun) {
    // 透传 changeset tag 输出，供 changesets/action 解析 "New tag:" 并创建 GitHub Release
    runCommand('pnpm', ['changeset', 'tag'], repoRoot, { inheritStdio: true });
  }
}

if (isMainEntry(import.meta.url)) {
  try {
    await main();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`ERROR: [changeset-publish] ${msg}\n`);
    process.exit(1);
  }
}
