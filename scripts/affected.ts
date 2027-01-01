#!/usr/bin/env node
// Monorepo 受影响包计算与工作区包解析脚本：按变更路径与 workspace 依赖图输出需校验的包清单及 GitHub Step Summary，供本地与 CI matrix 复用。
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 单个 workspace 包元数据。 */
export interface WorkspacePackage {
  readonly dir: string;
  readonly name: string;
  readonly version?: string;
  readonly private: boolean;
  readonly workspaceDeps: readonly string[];
}

/** 受影响范围判定结果。 */
export interface AffectedResult {
  readonly runRoot: boolean;
  readonly allPackages: boolean;
  readonly packages: readonly { readonly dir: string; readonly name: string }[];
}

/** 单条待发布 changeset 摘要。 */
export interface PendingChangeset {
  readonly file: string;
  readonly releases: readonly { readonly name: string; readonly type: string }[];
}

/** GitHub Step Summary 渲染附加信息。 */
export interface GitHubSummaryOptions {
  readonly event?: string;
  readonly baseRef?: string;
  readonly forceAll?: boolean;
  readonly pendingChangesets?: readonly PendingChangeset[];
}

/** 改动后必须触发全仓所有包校验的根级路径。 */
const GLOBAL_PACKAGE_FILES = new Set([
  'package.json',
  'pnpm-workspace.yaml',
  'pnpm-lock.yaml',
  'biome.json',
  'tsconfig.base.json',
  '.github/workflows/ci.yml',
]);

/** 改动后触发根级校验但不强制全包重建的路径前缀或文件。 */
const ROOT_TRIGGER_FILES = new Set([
  'tsconfig.scripts.json',
  'tsconfig.test.json',
  'vitest.config.ts',
]);
const ROOT_TRIGGER_PREFIXES = [
  'scripts/',
  'tests/',
  '.specify/',
  '.agents/',
  '.changeset/',
] as const;

/** 扫描 packages 子目录的 package.json 并建立 workspace 内部依赖图。 */
export function discoverWorkspacePackages(rootDir: string): WorkspacePackage[] {
  const packagesDir = path.join(rootDir, 'packages');
  if (!existsSync(packagesDir)) return [];

  const rawList: Array<{
    dir: string;
    name: string;
    version?: string;
    private: boolean;
    allDeps: string[];
  }> = [];

  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pkgPath = path.join(packagesDir, entry.name, 'package.json');
    if (!existsSync(pkgPath)) continue;
    const manifest = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
      name?: unknown;
      version?: unknown;
      private?: unknown;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
      optionalDependencies?: Record<string, string>;
    };
    if (typeof manifest.name !== 'string' || !manifest.name) continue;
    const depSet = new Set<string>();
    for (const field of [
      manifest.dependencies,
      manifest.devDependencies,
      manifest.peerDependencies,
      manifest.optionalDependencies,
    ]) {
      for (const depName of Object.keys(field ?? {})) depSet.add(depName);
    }
    rawList.push({
      dir: entry.name,
      name: manifest.name,
      ...(typeof manifest.version === 'string' && manifest.version
        ? { version: manifest.version }
        : {}),
      private: manifest.private === true,
      allDeps: [...depSet],
    });
  }

  const knownNames = new Set(rawList.map((item) => item.name));
  return rawList
    .map((item) => ({
      dir: item.dir,
      name: item.name,
      ...(item.version === undefined ? {} : { version: item.version }),
      private: item.private,
      workspaceDeps: item.allDeps.filter((dep) => knownNames.has(dep)).sort(),
    }))
    .sort((a, b) => a.dir.localeCompare(b.dir));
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

/** 解析标准 Changeset Markdown frontmatter 中的包名与升级级别列表。 */
export function parseChangesetFrontmatter(
  markdown: string,
): { readonly name: string; readonly type: string }[] {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown);
  if (!match?.[1]) return [];

  const releases: { readonly name: string; readonly type: string }[] = [];
  for (const rawLine of match[1].split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const entry = /^["']?([^"':]+?)["']?\s*:\s*(patch|minor|major)\s*$/.exec(line);
    if (entry?.[1] && entry[2]) {
      releases.push({ name: entry[1].trim(), type: entry[2] });
    }
  }
  return releases;
}

/** 扫描仓库根 `.changeset/*.md`（排除 README.md）并返回按文件名排序的待发布摘要。 */
export function readPendingChangesets(rootDir: string): PendingChangeset[] {
  const csDir = path.join(rootDir, '.changeset');
  if (!existsSync(csDir)) return [];

  const out: PendingChangeset[] = [];
  for (const entry of readdirSync(csDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (!entry.name.endsWith('.md') || entry.name.toLowerCase() === 'readme.md') continue;
    const content = readFileSync(path.join(csDir, entry.name), 'utf8');
    out.push({
      file: entry.name,
      releases: parseChangesetFrontmatter(content),
    });
  }
  return out.sort((a, b) => a.file.localeCompare(b.file));
}

/** 渲染写入 `$GITHUB_STEP_SUMMARY` 的 Markdown 摘要。 */
export function formatGitHubSummary(
  result: AffectedResult,
  options: GitHubSummaryOptions = {},
): string {
  const lines: string[] = ['## CI 受影响范围', ''];
  if (options.event) {
    lines.push(`- **触发事件**：\`${options.event}\``);
  }
  if (options.forceAll) {
    lines.push('- **计算模式**：全量（`--all`）');
  } else if (options.baseRef) {
    lines.push(`- **基准 ref**：\`${options.baseRef}\``);
  }
  lines.push(`- **执行根级检查（check-root）**：\`${String(result.runRoot)}\``);
  lines.push(`- **全仓包模式**：\`${String(result.allPackages)}\``);

  lines.push('', '### 受影响包', '');
  if (result.packages.length === 0) {
    lines.push('- 无受影响包');
  } else {
    for (const pkg of result.packages) {
      lines.push(`- \`${pkg.name}\`（\`packages/${pkg.dir}\`）`);
    }
  }

  if (options.pendingChangesets !== undefined) {
    lines.push('', '### 待发布 Changesets', '');
    if (options.pendingChangesets.length === 0) {
      lines.push('- 无待发布 changeset');
    } else {
      for (const item of options.pendingChangesets) {
        const desc =
          item.releases.length > 0
            ? item.releases.map((r) => `\`${r.name}\`: ${r.type}`).join('、')
            : '空 changeset';
        lines.push(`- \`.changeset/${item.file}\`：${desc}`);
      }
    }
  }

  return `${lines.join('\n')}\n`;
}

/** 规范化 git 变更路径为 POSIX 相对路径。 */
function normalizeRel(filePath: string): string {
  return filePath.trim().replaceAll('\\', '/').replace(/^\.\//, '');
}

/** 根据变更文件列表与 workspace 包图计算受影响范围（含反向依赖传导与删包全仓兜底）。 */
export function computeAffected(
  changedFiles: readonly string[],
  workspacePackages: readonly WorkspacePackage[],
): AffectedResult {
  const files = changedFiles.map(normalizeRel).filter(Boolean);
  if (files.length === 0) {
    return { runRoot: false, allPackages: false, packages: [] };
  }

  let runRoot = false;
  let allPackages = false;
  const affectedNames = new Set<string>();
  const byDir = new Map(workspacePackages.map((pkg) => [pkg.dir, pkg]));

  for (const file of files) {
    if (GLOBAL_PACKAGE_FILES.has(file)) {
      runRoot = true;
      allPackages = true;
      continue;
    }
    if (
      ROOT_TRIGGER_FILES.has(file) ||
      ROOT_TRIGGER_PREFIXES.some((prefix) => file.startsWith(prefix))
    ) {
      runRoot = true;
      continue;
    }
    const pkgMatch = /^packages\/([^/]+)\//.exec(file);
    if (pkgMatch?.[1]) {
      const target = byDir.get(pkgMatch[1]);
      if (target) {
        affectedNames.add(target.name);
        // 包内 rdt/ 脚本受根级 tsconfig.scripts.json 类型检查
        if (file.startsWith(`packages/${target.dir}/rdt/`)) {
          runRoot = true;
        }
      } else {
        // 整包目录被删除或出现未知子目录时触发全仓兜底校验，避免零检查漏检
        runRoot = true;
        allPackages = true;
      }
      continue;
    }
    // 其他根级文档或配置文件：只跑轻量根级检查
    runRoot = true;
  }

  if (allPackages) {
    return {
      runRoot: true,
      allPackages: true,
      packages: workspacePackages.map((pkg) => ({ dir: pkg.dir, name: pkg.name })),
    };
  }

  // 反向依赖传导：上游包变更时自动纳入所有直接与间接依赖它的下游包
  const dependents = new Map<string, string[]>();
  for (const pkg of workspacePackages) {
    for (const dep of pkg.workspaceDeps) {
      const list = dependents.get(dep) ?? [];
      list.push(pkg.name);
      dependents.set(dep, list);
    }
  }
  const queue = [...affectedNames];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    for (const dependent of dependents.get(current) ?? []) {
      if (!affectedNames.has(dependent)) {
        affectedNames.add(dependent);
        queue.push(dependent);
      }
    }
  }

  const packages = workspacePackages
    .filter((pkg) => affectedNames.has(pkg.name))
    .map((pkg) => ({ dir: pkg.dir, name: pkg.name }));

  return { runRoot, allPackages: false, packages };
}

/** 通过 git diff 读取相对基准 ref 的变更文件清单。 */
function readGitChangedFiles(rootDir: string, baseRef: string): string[] {
  const res = spawnSync('git', ['diff', '--name-only', `${baseRef}...HEAD`], {
    cwd: rootDir,
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    const fallback = spawnSync('git', ['diff', '--name-only', baseRef, 'HEAD'], {
      cwd: rootDir,
      encoding: 'utf8',
    });
    if (fallback.status !== 0) {
      throw new Error(
        `git diff 失败 (${baseRef}): ${fallback.stderr.trim() || res.stderr.trim() || '未知错误'}`,
      );
    }
    return fallback.stdout.split(/\r?\n/).filter(Boolean);
  }
  return res.stdout.split(/\r?\n/).filter(Boolean);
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

const HELP = [
  '根据变更文件与 workspace 依赖图计算受影响范围，并可选生成 GitHub Step Summary。',
  '用法:',
  '  node scripts/affected.ts [--base <ref>] [--files <a,b,...>] [--all] [--event <name>] [--summary-file <path>] [--json | --github-output]',
].join('\n');

function main(): void {
  let baseRef = 'origin/main';
  let filesArg: string | undefined;
  let forceAll = false;
  let eventName: string | undefined;
  let summaryFile: string | undefined;
  let mode: 'json' | 'github-output' = 'json';

  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '-h' || arg === '--help') {
      process.stdout.write(`${HELP}\n`);
      return;
    }
    if (arg === '--base') {
      const value = args[i + 1];
      if (!value) {
        process.stderr.write('ERROR: [affected] --base 需要参数\n');
        process.exit(1);
      }
      baseRef = value;
      i += 1;
    } else if (arg === '--files') {
      const value = args[i + 1];
      if (value === undefined) {
        process.stderr.write('ERROR: [affected] --files 需要参数\n');
        process.exit(1);
      }
      filesArg = value;
      i += 1;
    } else if (arg === '--event') {
      const value = args[i + 1];
      if (!value) {
        process.stderr.write('ERROR: [affected] --event 需要参数\n');
        process.exit(1);
      }
      eventName = value;
      i += 1;
    } else if (arg === '--summary-file') {
      const value = args[i + 1];
      if (!value) {
        process.stderr.write('ERROR: [affected] --summary-file 需要参数\n');
        process.exit(1);
      }
      summaryFile = value;
      i += 1;
    } else if (arg === '--all') {
      forceAll = true;
    } else if (arg === '--json') {
      mode = 'json';
    } else if (arg === '--github-output') {
      mode = 'github-output';
    } else {
      process.stderr.write(`ERROR: [affected] 未知参数: ${arg}\n`);
      process.exit(1);
    }
  }

  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const workspacePackages = discoverWorkspacePackages(rootDir);

  let result: AffectedResult;
  if (forceAll) {
    result = {
      runRoot: true,
      allPackages: true,
      packages: workspacePackages.map((pkg) => ({ dir: pkg.dir, name: pkg.name })),
    };
  } else {
    const changed =
      filesArg !== undefined
        ? filesArg.split(',').filter(Boolean)
        : readGitChangedFiles(rootDir, baseRef);
    result = computeAffected(changed, workspacePackages);
  }

  if (summaryFile) {
    const summary = formatGitHubSummary(result, {
      ...(eventName === undefined ? {} : { event: eventName }),
      baseRef,
      forceAll,
      pendingChangesets: readPendingChangesets(rootDir),
    });
    appendFileSync(summaryFile, summary, 'utf8');
  }

  if (mode === 'github-output') {
    process.stdout.write(`run_root=${String(result.runRoot)}\n`);
    process.stdout.write(`all_packages=${String(result.allPackages)}\n`);
    process.stdout.write(`has_packages=${String(result.packages.length > 0)}\n`);
    process.stdout.write(`packages=${JSON.stringify(result.packages)}\n`);
    return;
  }

  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

if (isMainEntry(import.meta.url)) {
  main();
}
