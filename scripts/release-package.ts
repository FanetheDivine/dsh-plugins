#!/usr/bin/env node
// Monorepo 单包发布脚本：校验目标包 -> 升级版本 -> 归档该包 CHANGELOG -> 提交并打 `<pkg-name>@<version>` tag -> 推送触发 publish.yml。
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { archivePackageChangelog, planArchive, resolvePackageDir } from './release-archive.ts';

const HELP = [
  '发布单个插件包的新版本并推送 `<pkg-name>@<version>` tag 触发 CI 发布。',
  '用法:',
  '  pnpm release -- <短名|包名> [patch|minor|major|<semver>] [--no-push] [--allow-empty-changelog]',
  '示例:',
  '  pnpm release -- lark-bridge patch',
  '  pnpm release -- dsh-plugin-meta-tools minor',
].join('\n');

/** 执行子命令并在非零退出时抛出明确错误。 */
function runStep(command: string, args: readonly string[], cwd: string): string {
  const isWinCmd = process.platform === 'win32' && (command === 'pnpm' || command === 'npm');
  const res = isWinCmd
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', [command, ...args].join(' ')], {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    : spawnSync(command, [...args], {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
  if (res.status !== 0) {
    const output = `${res.stdout ?? ''}\n${res.stderr ?? ''}`.trim();
    throw new Error(`命令失败：${command} ${args.join(' ')}\n${output}`);
  }
  return res.stdout ?? '';
}

/** 格式化单包发布 tag 名称。 */
export function formatReleaseTag(pkgName: string, version: string): string {
  return `${pkgName}@${version}`;
}

/** 解析单包发布 tag 名称，拆出包名与版本号。 */
export function parseReleaseTag(tag: string): { name: string; version: string } | null {
  const idx = tag.lastIndexOf('@');
  if (idx <= 0 || idx === tag.length - 1) return null;
  const name = tag.slice(0, idx);
  const version = tag.slice(idx + 1);
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) return null;
  return { name, version };
}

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

function main(): void {
  const positional: string[] = [];
  let noPush = false;
  let allowEmptyChangelog = false;

  for (const arg of process.argv.slice(2)) {
    if (arg === '-h' || arg === '--help') {
      process.stdout.write(`${HELP}\n`);
      return;
    }
    if (arg === '--no-push') {
      noPush = true;
    } else if (arg === '--allow-empty-changelog') {
      allowEmptyChangelog = true;
    } else if (arg === '--') {
      continue;
    } else if (arg.startsWith('-')) {
      process.stderr.write(`ERROR: [release-package] 未知参数: ${arg}\n`);
      process.exit(1);
    } else {
      positional.push(arg);
    }
  }

  const pkgSelector = positional[0];
  const bump = positional[1] ?? 'patch';
  if (!pkgSelector) {
    process.stderr.write(`ERROR: [release-package] 缺少目标包名\n${HELP}\n`);
    process.exit(1);
  }

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const pkgDir = resolvePackageDir(repoRoot, pkgSelector);
  const pkgShort = path.basename(pkgDir);
  const pkgPath = path.join(pkgDir, 'package.json');
  const manifest = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
    name?: string;
    version?: string;
    private?: boolean;
  };
  if (!manifest.name || !manifest.version) {
    process.stderr.write(`ERROR: [release-package] ${pkgPath} 缺少 name 或 version\n`);
    process.exit(1);
  }
  if (manifest.private === true) {
    process.stderr.write(`ERROR: [release-package] ${manifest.name} 为私有包，禁止发布\n`);
    process.exit(1);
  }

  const branch = runStep('git', ['rev-parse', '--abbrev-ref', 'HEAD'], repoRoot).trim();
  if (branch !== 'main') {
    process.stderr.write(`ERROR: [release-package] 必须在 main 分支发布，当前为 ${branch}\n`);
    process.exit(1);
  }
  const dirty = runStep('git', ['status', '--porcelain'], repoRoot).trim();
  if (dirty) {
    process.stderr.write('ERROR: [release-package] 工作区不干净，请先提交或暂存变更\n');
    process.exit(1);
  }

  const changelogPath = path.join(pkgDir, 'CHANGELOG.md');
  const changelogContent = existsSync(changelogPath) ? readFileSync(changelogPath, 'utf8') : '';
  const preview = planArchive(changelogContent, manifest.version, '1970-01-01');
  if (!preview.body && !allowEmptyChangelog) {
    process.stderr.write(
      `ERROR: [release-package] packages/${pkgShort}/CHANGELOG.md 没有待发布条目（可传 --allow-empty-changelog 跳过）\n`,
    );
    process.exit(1);
  }

  console.log(`[release] 1/5 执行全量校验 (${manifest.name} 及上游依赖)...`);
  runStep('pnpm', ['--filter', `${manifest.name}...`, 'full-check'], repoRoot);

  console.log(`[release] 2/5 升级版本号 (${bump})...`);
  runStep('npm', ['version', bump, '--no-git-tag-version'], pkgDir);
  const updated = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version: string };
  const nextVersion = updated.version;
  const tag = formatReleaseTag(manifest.name, nextVersion);

  console.log(`[release] 3/5 归档 CHANGELOG -> ${nextVersion}...`);
  const archived = archivePackageChangelog({
    pkgDir,
    repoRoot,
    version: nextVersion,
    pkgName: manifest.name,
    commit: false,
  });

  console.log(`[release] 4/5 提交版本变更并创建 tag ${tag}...`);
  const toAdd = [
    `packages/${pkgShort}/package.json`,
    ...archived.files.map((file) => `packages/${pkgShort}/${file.rel}`),
  ];
  runStep('git', ['add', ...toAdd], repoRoot);
  runStep('git', ['commit', '-m', `release(${pkgShort}): v${nextVersion}`], repoRoot);
  runStep('git', ['tag', '-a', tag, '-m', `${manifest.name} ${nextVersion}`], repoRoot);

  if (noPush) {
    console.log(`[release] 5/5 --no-push 模式完成：已创建本地提交与 tag ${tag}`);
    return;
  }

  console.log(`[release] 5/5 推送 main 与 tag ${tag}...`);
  runStep('git', ['push'], repoRoot);
  runStep('git', ['push', 'origin', tag], repoRoot);
  console.log(`[release] 发布触发完成：${tag}`);
}

if (isMainEntry(import.meta.url)) {
  main();
}
