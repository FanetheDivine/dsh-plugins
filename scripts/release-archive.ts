#!/usr/bin/env node
// CHANGELOG 归档脚本，支持 monorepo 单包归档：将目标包 CHANGELOG.md 条目归档至 changelogs/CHANGE.<version>.md 并重置模板。
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 空 CHANGELOG.md 模板。 */
const TEMPLATE = '# Changelog\n';

/** 单条待写入的归档文件描述。 */
export interface ArchiveFile {
  rel: string;
  content: string;
}

/** 归档计划结果。 */
export interface ArchivePlan {
  body: string;
  files: ArchiveFile[];
}

/** 计算归档计划：有条目时产出归档文件与重置后的 CHANGELOG.md，剥离可选的 ## Unreleased 副标题；无条目时返回空正文。 */
export function planArchive(changelog: string, version: string, date: string): ArchivePlan {
  const lines = changelog.split(/\r?\n/);
  const firstHeading = lines.findIndex((line) => /^#+\s/.test(line.trim()));
  let rest = lines.slice(firstHeading + 1);
  // 跳过开头的空行与可选的 `## Unreleased` / `## [Unreleased]` 副标题，避免归档文件重复标题或把空副标题当正文。
  let start = 0;
  while (start < rest.length && rest[start]?.trim() === '') start += 1;
  if (start < rest.length && /^##\s+\[?Unreleased\]?\s*$/i.test(rest[start]?.trim() ?? '')) {
    start += 1;
  }
  rest = rest.slice(start);
  const body = rest.join('\n').trim();
  const files: ArchiveFile[] = [];
  if (body) {
    files.push({
      rel: `changelogs/CHANGE.${version}.md`,
      content: `# Changelog\n\n## [${version}] - ${date}\n\n${body}\n`,
    });
  }
  if (changelog.trim() !== TEMPLATE.trim()) {
    files.push({ rel: 'CHANGELOG.md', content: TEMPLATE });
  }
  return { body, files };
}

/** 解析目标包目录（支持短目录名或完整包名）。 */
export function resolvePackageDir(rootDir: string, pkgSelector: string): string {
  const direct = path.join(rootDir, 'packages', pkgSelector);
  if (existsSync(path.join(direct, 'package.json'))) return direct;

  const packagesDir = path.join(rootDir, 'packages');
  if (existsSync(packagesDir)) {
    for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const candidate = path.join(packagesDir, entry.name);
      const pkgPath = path.join(candidate, 'package.json');
      if (!existsSync(pkgPath)) continue;
      try {
        const parsed = JSON.parse(readFileSync(pkgPath, 'utf8')) as { name?: unknown };
        if (parsed.name === pkgSelector) return candidate;
      } catch {
        // 忽略无效 manifest
      }
    }
  }
  throw new Error(`未找到目标包: ${pkgSelector}`);
}

/** 执行单个包的归档落盘（可选是否自动 git add + commit）。 */
export function archivePackageChangelog(options: {
  readonly pkgDir: string;
  readonly repoRoot: string;
  readonly version: string;
  readonly pkgName: string;
  readonly commit?: boolean;
  readonly date?: string;
}): ArchivePlan {
  const changelogPath = path.join(options.pkgDir, 'CHANGELOG.md');
  const raw = existsSync(changelogPath) ? readFileSync(changelogPath, 'utf8') : TEMPLATE;
  const date = options.date ?? new Date().toISOString().slice(0, 10);
  const plan = planArchive(raw, options.version, date);

  for (const file of plan.files) {
    const abs = path.join(options.pkgDir, file.rel);
    if (file.rel.includes('/')) {
      mkdirSync(path.dirname(abs), { recursive: true });
    }
    writeFileSync(abs, file.content, 'utf8');
  }

  if (options.commit && plan.files.length > 0) {
    const repoRelFiles = plan.files.map((file) =>
      path.relative(options.repoRoot, path.join(options.pkgDir, file.rel)).replaceAll('\\', '/'),
    );
    const addRes = spawnSync('git', ['add', ...repoRelFiles], {
      cwd: options.repoRoot,
      encoding: 'utf8',
    });
    if (addRes.status !== 0) {
      throw new Error(addRes.stderr || 'git add failed');
    }
    const commitRes = spawnSync(
      'git',
      [
        'commit',
        '-m',
        `chore(release): archive ${options.pkgName} changelog for v${options.version}`,
      ],
      { cwd: options.repoRoot, encoding: 'utf8' },
    );
    if (commitRes.status !== 0) {
      throw new Error(commitRes.stderr || 'git commit failed');
    }
  }

  return plan;
}

/** 输出用法说明。 */
function printHelp(): void {
  process.stdout.write(
    `${[
      '归档目标包 CHANGELOG.md 条目到 changelogs/CHANGE.<version>.md 并重置 CHANGELOG.md。',
      '用法: node scripts/release-archive.ts --pkg <短名|包名> [--no-commit] [-h | --help]',
    ].join('\n')}\n`,
  );
}

/** 规范化脚本路径以安全判断是否作为主入口直接执行。 */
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

function runReleaseArchive(): void {
  let pkgSelector: string | undefined;
  let shouldCommit = true;

  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '-h' || arg === '--help') {
      printHelp();
      return;
    }
    if (arg === '--pkg') {
      const value = args[i + 1];
      if (!value) {
        process.stderr.write('ERROR: [release-archive] --pkg 需要参数\n');
        process.exit(1);
      }
      pkgSelector = value;
      i += 1;
    } else if (arg === '--no-commit') {
      shouldCommit = false;
    } else {
      process.stderr.write(`ERROR: [release-archive] unknown argument: ${arg}\n`);
      process.exit(1);
    }
  }

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const pkgDir = pkgSelector ? resolvePackageDir(repoRoot, pkgSelector) : process.cwd();
  const pkgPath = path.join(pkgDir, 'package.json');

  let parsedPkg: unknown;
  try {
    parsedPkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`ERROR: [release-archive] package.json 解析失败：${msg}\n`);
    process.exit(1);
  }
  if (!parsedPkg || typeof parsedPkg !== 'object' || Array.isArray(parsedPkg)) {
    process.stderr.write('ERROR: [release-archive] package.json 必须是 JSON 对象\n');
    process.exit(1);
  }
  const { name, version } = parsedPkg as { name?: unknown; version?: unknown };
  if (typeof name !== 'string' || !name) {
    process.stderr.write('ERROR: [release-archive] package.json 缺少合法的 name 字段\n');
    process.exit(1);
  }
  if (
    typeof version !== 'string' ||
    !/^[0-9A-Za-z._+-]+$/.test(version) ||
    version.includes('..')
  ) {
    process.stderr.write('ERROR: [release-archive] package.json 缺少合法的 version 字段\n');
    process.exit(1);
  }

  const plan = archivePackageChangelog({
    pkgDir,
    repoRoot,
    version,
    pkgName: name,
    commit: shouldCommit,
  });

  if (plan.body) {
    console.log(
      `[release-archive] ${name}: 归档 ${plan.body.split('\n').length} 行到 changelogs/CHANGE.${version}.md`,
    );
  } else if (plan.files.length === 0) {
    console.log(`[release-archive] ${name}: CHANGELOG.md 没有待归档条目，跳过`);
  } else {
    console.log(`[release-archive] ${name}: CHANGELOG.md 无正文条目，仅重置为模板`);
  }
}

if (isMainEntry(import.meta.url)) {
  runReleaseArchive();
}
