/**
 * 通用忽略规则加载与祖先忽略判定：
 * 复用 `sidebar-file-tools/dir-search.ts` 的 `.gitignore` 规则解析器，
 * 支持 `.gitignore`、`.ignore`、`.rgignore` 与 `.git/info/exclude`（含 git worktree）。
 */
import { readFile, realpath, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';

import {
  type GitignoreRule,
  matchGitignoreRules,
  parseGitignoreFile,
} from '../sidebar-file-tools/dir-search.ts';

/** 目录生效的忽略规则上下文。 */
export interface DirectoryIgnoreContext {
  readonly rules: readonly GitignoreRule[];
  readonly inGitRepo: boolean;
}

/** 单个目录的 `.git` 标记探测结果。 */
interface GitMarker {
  readonly hasGit: boolean;
  readonly excludeFile?: string;
}

/** 将路径规范为统一 `/` 分隔的绝对路径（Windows 上大小写无关）。 */
export function canonicalFsPath(
  filePath: string,
  platform: NodeJS.Platform = process.platform,
): string {
  const normalized = resolve(filePath).replaceAll('\\', '/');
  const trimmed =
    normalized.length > 1 && !(normalized.length === 3 && normalized[1] === ':')
      ? normalized.replace(/\/+$/, '')
      : normalized;
  return platform === 'win32' ? trimmed.toLowerCase() : trimmed;
}

/** 判断 `child` 是否等于 `parent` 或位于 `parent` 目录内部。 */
export function isWithinDirectory(
  child: string,
  parent: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const c = canonicalFsPath(child, platform);
  const p = canonicalFsPath(parent, platform);
  if (c === p) return true;
  const prefix = p.endsWith('/') ? p : `${p}/`;
  return c.startsWith(prefix);
}

/** 读取 UTF-8 文本文件，缺失或不可读时返回 `undefined`。 */
async function readTextIfExists(filePath: string): Promise<string | undefined> {
  try {
    return await readFile(filePath, 'utf8');
  } catch {
    return undefined;
  }
}

/** 探测目录下的 `.git`（目录或 git worktree 的 `.git` 文件）并定位 `info/exclude`。 */
async function resolveGitMarker(dir: string): Promise<GitMarker> {
  const markerPath = join(dir, '.git');
  let info: Awaited<ReturnType<typeof stat>>;
  try {
    info = await stat(markerPath);
  } catch {
    return { hasGit: false };
  }
  if (info.isDirectory()) {
    return { hasGit: true, excludeFile: join(markerPath, 'info', 'exclude') };
  }
  if (!info.isFile()) return { hasGit: false };
  const text = await readTextIfExists(markerPath);
  const match = text === undefined ? null : /^gitdir:\s*(.+)$/m.exec(text);
  if (match?.[1] === undefined) return { hasGit: true };
  const gitDir = resolve(dir, match[1].trim());
  const commonText = await readTextIfExists(join(gitDir, 'commondir'));
  const commonDir =
    commonText !== undefined && commonText.trim() !== ''
      ? resolve(gitDir, commonText.trim())
      : gitDir;
  return { hasGit: true, excludeFile: join(commonDir, 'info', 'exclude') };
}

/** 按 ripgrep 优先级加载单个目录的忽略规则（后加载覆盖先加载）。 */
async function loadRulesFromDirectory(
  dir: string,
  options: {
    readonly includeGitignore: boolean;
    readonly excludeFile?: string;
    readonly basePrefix: string;
    readonly ancestorOffset: string;
  },
): Promise<GitignoreRule[]> {
  const rules: GitignoreRule[] = [];
  const files: string[] = [];
  if (options.excludeFile !== undefined) files.push(options.excludeFile);
  if (options.includeGitignore) files.push(join(dir, '.gitignore'));
  files.push(join(dir, '.ignore'), join(dir, '.rgignore'));
  for (const file of files) {
    const content = await readTextIfExists(file);
    if (content !== undefined) {
      rules.push(...parseGitignoreFile(content, options.basePrefix, options.ancestorOffset));
    }
  }
  return rules;
}

/** 收集严格位于 `dir` 之上的全部祖先目录（从最外层到直接父目录）。 */
function collectAncestors(dir: string): string[] {
  const ancestors: string[] = [];
  let current = resolve(dir);
  while (true) {
    const parent = dirname(current);
    if (parent === current) break;
    ancestors.push(parent);
    current = parent;
  }
  ancestors.reverse();
  return ancestors;
}

/** 判断目录是否被祖先忽略文件排除，同时返回所属 Git 仓库根目录（如有）。 */
async function inspectAncestorIgnore(
  dir: string,
  platform: NodeJS.Platform,
): Promise<{ readonly ignored: boolean; readonly gitRoot: string | undefined }> {
  const resolvedDir = resolve(dir);
  const ancestors = collectAncestors(resolvedDir);
  const ownGit = await resolveGitMarker(resolvedDir);

  let gitRootIndex = -1;
  let gitExcludeFile: string | undefined;
  if (!ownGit.hasGit) {
    for (let i = ancestors.length - 1; i >= 0; i -= 1) {
      const marker = await resolveGitMarker(ancestors[i] as string);
      if (marker.hasGit) {
        gitRootIndex = i;
        gitExcludeFile = marker.excludeFile;
        break;
      }
    }
  }
  const gitRoot = ownGit.hasGit
    ? resolvedDir
    : gitRootIndex >= 0
      ? ancestors[gitRootIndex]
      : undefined;

  const ancestorRuleSets: Array<{
    readonly index: number;
    readonly origin: string;
    readonly rules: readonly GitignoreRule[];
  }> = [];
  for (let i = 0; i < ancestors.length; i += 1) {
    const ancestor = ancestors[i] as string;
    const inGitScope = gitRootIndex >= 0 && i >= gitRootIndex;
    const rules = await loadRulesFromDirectory(ancestor, {
      includeGitignore: inGitScope,
      ...(i === gitRootIndex && gitExcludeFile !== undefined
        ? { excludeFile: gitExcludeFile }
        : {}),
      basePrefix: '',
      ancestorOffset: '',
    });
    if (rules.length > 0) {
      ancestorRuleSets.push({ index: i, origin: ancestor, rules });
    }
  }
  if (ancestorRuleSets.length === 0) return { ignored: false, gitRoot };

  const firstIndex = ancestorRuleSets[0]?.index ?? 0;
  const prefixes = [...ancestors.slice(firstIndex + 1), resolvedDir];
  for (const prefix of prefixes) {
    let ignored = false;
    const prefixKey = canonicalFsPath(prefix, platform);
    for (const set of ancestorRuleSets) {
      if (
        !isWithinDirectory(prefix, set.origin, platform) ||
        prefixKey === canonicalFsPath(set.origin, platform)
      ) {
        continue;
      }
      const relPath = relative(set.origin, prefix).replaceAll('\\', '/');
      ignored = matchGitignoreRules(set.rules, relPath, true, ignored);
    }
    if (ignored) return { ignored: true, gitRoot };
  }
  return { ignored: false, gitRoot };
}

/**
 * 判断显式传入的目录 `targetRoot` 在执行 `grep` 时是否应屏蔽祖先忽略文件（`--no-ignore-parent`）。
 * 命中祖先 `.gitignore`/`.ignore`/`.rgignore`/`.git/info/exclude`，或经符号链接跨越所属 Git 仓库边界时返回 `true`。
 */
export async function shouldDisableParentIgnore(
  targetRoot: string,
  platform: NodeJS.Platform = process.platform,
): Promise<boolean> {
  const logical = await inspectAncestorIgnore(targetRoot, platform);
  if (logical.ignored) return true;
  const realRoot = await realpath(targetRoot).catch(() => targetRoot);
  if (canonicalFsPath(realRoot, platform) === canonicalFsPath(targetRoot, platform)) {
    return false;
  }
  const real = await inspectAncestorIgnore(realRoot, platform);
  if (real.ignored) return true;
  if (logical.gitRoot !== undefined && !isWithinDirectory(realRoot, logical.gitRoot, platform)) {
    return true;
  }
  return false;
}

/**
 * 加载对 `targetRoot` 生效的忽略规则集合（供 `grep` 软链发现跳过被忽略目录）。
 * @param targetRoot - 搜索根目录。
 * @param includeAncestors - 为 `false` 时仅加载 `targetRoot` 自身规则，不继承祖先忽略文件。
 */
export async function loadDirectoryIgnoreRules(
  targetRoot: string,
  includeAncestors: boolean,
): Promise<DirectoryIgnoreContext> {
  const resolvedRoot = resolve(targetRoot);
  const ancestors = collectAncestors(resolvedRoot);
  const ownGit = await resolveGitMarker(resolvedRoot);

  let gitRootIndex = -1;
  let gitExcludeFile: string | undefined;
  if (!ownGit.hasGit) {
    for (let i = ancestors.length - 1; i >= 0; i -= 1) {
      const marker = await resolveGitMarker(ancestors[i] as string);
      if (marker.hasGit) {
        gitRootIndex = i;
        gitExcludeFile = marker.excludeFile;
        break;
      }
    }
  }
  const inGitRepo = ownGit.hasGit || gitRootIndex >= 0;
  const rules: GitignoreRule[] = [];

  if (includeAncestors) {
    for (let i = 0; i < ancestors.length; i += 1) {
      const ancestor = ancestors[i] as string;
      const inGitScope = gitRootIndex >= 0 && i >= gitRootIndex;
      const ancestorOffset = relative(ancestor, resolvedRoot).replaceAll('\\', '/');
      rules.push(
        ...(await loadRulesFromDirectory(ancestor, {
          includeGitignore: inGitScope,
          ...(i === gitRootIndex && gitExcludeFile !== undefined
            ? { excludeFile: gitExcludeFile }
            : {}),
          basePrefix: '',
          ancestorOffset,
        })),
      );
    }
  }

  rules.push(
    ...(await loadRulesFromDirectory(resolvedRoot, {
      includeGitignore: inGitRepo,
      ...(ownGit.excludeFile !== undefined ? { excludeFile: ownGit.excludeFile } : {}),
      basePrefix: '',
      ancestorOffset: '',
    })),
  );
  return { rules, inGitRepo };
}

/** 加载 `targetRoot` 内部子目录自身的忽略文件规则。 */
export async function loadSubdirIgnoreRules(
  subDir: string,
  relPrefix: string,
  inGitRepo: boolean,
): Promise<readonly GitignoreRule[]> {
  return loadRulesFromDirectory(subDir, {
    includeGitignore: inGitRepo,
    basePrefix: relPrefix,
    ancestorOffset: '',
  });
}
