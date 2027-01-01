#!/usr/bin/env node
// 非交互式 Changeset 生成脚本：供 Agent 与开发者通过命令行校验包名与升级级别并写入 `.changeset/<slug>.md`。
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { discoverWorkspacePackages, type WorkspacePackage } from './affected.ts';

/** 允许的 SemVer 升级级别。 */
export type BumpType = 'patch' | 'minor' | 'major';

/** 单条 changeset 包升级声明。 */
export interface ChangesetEntry {
  readonly name: string;
  readonly type: BumpType;
}

/** changeset 写入计划。 */
export interface ChangesetPlan {
  readonly fileName: string;
  readonly content: string;
}

const VALID_BUMPS = new Set<string>(['patch', 'minor', 'major']);

const HELP = [
  '非交互式新增一条 Changeset 文件到 `.changeset/<slug>.md`。',
  '用法:',
  '  node scripts/add-changeset.ts --pkg <短名|包名>:<patch|minor|major> [--pkg ...] --summary <说明> [--name <slug>] [-h | --help]',
  '示例:',
  '  pnpm changeset:add -- --pkg meta-tools:minor --summary "新增批量会话查询工具"',
].join('\n');

/** 解析单条 `<短名|包名>:<patch|minor|major>` 声明并校验包存在且非私有。 */
export function parsePackageBumpSpec(
  raw: string,
  workspacePackages: readonly WorkspacePackage[],
): ChangesetEntry {
  const idx = raw.lastIndexOf(':');
  if (idx <= 0 || idx === raw.length - 1) {
    throw new Error(`非法 --pkg 参数格式（期望 <包名>:<patch|minor|major>）: ${raw}`);
  }
  const selector = raw.slice(0, idx).trim();
  const bump = raw.slice(idx + 1).trim();
  if (!VALID_BUMPS.has(bump)) {
    throw new Error(`非法升级级别 "${bump}"（仅允许 patch、minor、major）`);
  }

  const matched = workspacePackages.find((pkg) => pkg.dir === selector || pkg.name === selector);
  if (!matched) {
    throw new Error(`未找到目标包: ${selector}`);
  }
  if (matched.private) {
    throw new Error(`私有包禁止添加 changeset: ${matched.name}`);
  }

  return { name: matched.name, type: bump as BumpType };
}

/** 清洗 changeset 文件名 slug 为小写 kebab-case。 */
export function sanitizeChangesetSlug(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug) {
    throw new Error(`无效的 changeset slug: ${raw}`);
  }
  return slug;
}

/** 将包升级条目与变更说明渲染为标准 Changeset Markdown。 */
export function formatChangesetMarkdown(
  entries: readonly ChangesetEntry[],
  summary: string,
): string {
  if (entries.length === 0) {
    throw new Error('至少需要通过 --pkg 指定一个公开插件包');
  }
  const trimmedSummary = summary.trim();
  if (!trimmedSummary) {
    throw new Error('变更说明不能为空（请通过 --summary 提供）');
  }

  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.name)) {
      throw new Error(`重复指定包: ${entry.name}`);
    }
    seen.add(entry.name);
  }

  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
  const frontmatter = sorted.map((entry) => `"${entry.name}": ${entry.type}`);
  return ['---', ...frontmatter, '---', '', trimmedSummary, ''].join('\n');
}

/** 根据命令行声明构造 `.changeset/<slug>.md` 写入计划。 */
export function buildChangesetPlan(options: {
  readonly specs: readonly string[];
  readonly summary: string;
  readonly workspacePackages: readonly WorkspacePackage[];
  readonly name?: string;
}): ChangesetPlan {
  const entries = options.specs.map((spec) =>
    parsePackageBumpSpec(spec, options.workspacePackages),
  );
  const content = formatChangesetMarkdown(entries, options.summary);
  const slug = options.name
    ? sanitizeChangesetSlug(options.name)
    : `change-${randomBytes(4).toString('hex')}`;
  return { fileName: `${slug}.md`, content };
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

function main(): void {
  const specs: string[] = [];
  let summary = '';
  let name: string | undefined;

  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '-h' || arg === '--help') {
      process.stdout.write(`${HELP}\n`);
      return;
    }
    if (arg === '--') continue;
    if (arg === '--pkg') {
      const value = args[i + 1];
      if (!value) {
        process.stderr.write('ERROR: [add-changeset] --pkg 需要参数\n');
        process.exit(1);
      }
      specs.push(value);
      i += 1;
    } else if (arg === '--summary') {
      const value = args[i + 1];
      if (value === undefined) {
        process.stderr.write('ERROR: [add-changeset] --summary 需要参数\n');
        process.exit(1);
      }
      summary = value;
      i += 1;
    } else if (arg === '--name') {
      const value = args[i + 1];
      if (!value) {
        process.stderr.write('ERROR: [add-changeset] --name 需要参数\n');
        process.exit(1);
      }
      name = value;
      i += 1;
    } else {
      process.stderr.write(`ERROR: [add-changeset] 未知参数: ${arg}\n`);
      process.exit(1);
    }
  }

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const workspacePackages = discoverWorkspacePackages(repoRoot);

  let plan: ChangesetPlan;
  try {
    plan = buildChangesetPlan({
      specs,
      summary,
      workspacePackages,
      ...(name === undefined ? {} : { name }),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`ERROR: [add-changeset] ${msg}\n`);
    process.exit(1);
  }

  const csDir = path.join(repoRoot, '.changeset');
  mkdirSync(csDir, { recursive: true });
  const targetPath = path.join(csDir, plan.fileName);
  if (existsSync(targetPath)) {
    process.stderr.write(`ERROR: [add-changeset] 文件已存在: .changeset/${plan.fileName}\n`);
    process.exit(1);
  }
  writeFileSync(targetPath, plan.content, 'utf8');
  process.stdout.write(`[add-changeset] 已写入 .changeset/${plan.fileName}\n`);
}

if (isMainEntry(import.meta.url)) {
  main();
}
