/**
 * 显式 `path` 下的符号链接/联接点子目录发现与参数分批：
 * 通过三级优先有界 BFS 收集有效软链目录，过滤悬空软链、循环软链与同可见度内部互链，
 * 并按命令行字节预算切分位置参数交给 ripgrep 执行。
 */
import type { Dirent } from 'node:fs';
import { readdir, realpath, stat } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';

import {
  type GitignoreRule,
  matchGitignoreRules,
  VCS_METADATA_NAMES,
} from '../sidebar-file-tools/dir-search.ts';
import {
  canonicalFsPath,
  type DirectoryIgnoreContext,
  isWithinDirectory,
  loadSubdirIgnoreRules,
} from './ignore.ts';

/** 默认单次发现最多扫描的目录数（防止超大目录树阻塞搜索）。 */
export const DEFAULT_MAX_SCAN_DIRS = 512;

/** 默认单次发现最大目录深度（覆盖直接包、作用域包与常见多级分组目录）。 */
export const DEFAULT_MAX_SCAN_DEPTH = 4;

/** 单批 ripgrep 位置参数的最大 UTF-8 字节预算（远低于 Windows 32 KiB 命令行上限）。 */
export const DEFAULT_MAX_ARGV_BYTES = 16 * 1024;

/** 软链子目录发现选项。 */
export interface DiscoverSymlinksOptions {
  /** 是否允许进入隐藏目录（`glob` 为 `true`，`grep` 为 `false`）。 */
  readonly includeHidden: boolean;
  /** 对 `targetRoot` 生效的忽略规则（`grep` 传入，`glob` 缺省）。 */
  readonly ignore?: DirectoryIgnoreContext | undefined;
  /** 规范化后的 `pattern` 或 `include`，用于识别显式指向内部软链别名的静态前缀。 */
  readonly globFilter?: string | undefined;
  readonly platform?: NodeJS.Platform | undefined;
  readonly maxScanDirs?: number | undefined;
  readonly maxScanDepth?: number | undefined;
  readonly signal?: AbortSignal | undefined;
}

/** BFS 队列节点。 */
interface ScanNode {
  readonly absDir: string;
  readonly relPosix: string;
  readonly realDir: string;
  readonly realDirKey: string;
  readonly depth: number;
  readonly ignoreRules: readonly GitignoreRule[];
}

/** 判断相对 POSIX 路径是否包含以 `.` 开头的隐藏段。 */
function hasHiddenSegment(relPosix: string): boolean {
  return relPosix.split('/').some((seg) => seg.startsWith('.'));
}

/** 提取 glob 开头的纯静态目录前缀（遇通配符即止）。 */
function staticGlobPrefix(globFilter: string | undefined): string {
  if (globFilter === undefined || globFilter === '') return '';
  const trimmed = globFilter.replace(/^\/+/, '');
  const segments = trimmed.split('/');
  const literal: string[] = [];
  for (const seg of segments) {
    if (seg === '' || /[*?[\]{}!]/.test(seg)) break;
    literal.push(seg);
  }
  return literal.join('/');
}

/** 判断 glob 的静态前缀是否显式命中软链相对路径。 */
function globExplicitlyTargets(relPosix: string, prefix: string): boolean {
  if (prefix === '') return false;
  return (
    relPosix === prefix || relPosix.startsWith(`${prefix}/`) || prefix.startsWith(`${relPosix}/`)
  );
}

/** 构造子目录的规范真实路径键（真实子目录无需额外 `realpath` 系统调用）。 */
function appendCanonicalChild(
  parentRealKey: string,
  childName: string,
  platform: NodeJS.Platform,
): string {
  const base = parentRealKey.endsWith('/') ? parentRealKey : `${parentRealKey}/`;
  const seg = platform === 'win32' ? childName.toLowerCase() : childName;
  return `${base}${seg}`;
}

/** 将目录条目排序：非隐藏项优先，同组按名称升序以保证结果稳定。 */
function sortEntries(entries: readonly Dirent[]): Dirent[] {
  return [...entries].sort((a, b) => {
    const aHidden = a.name.startsWith('.') ? 1 : 0;
    const bHidden = b.name.startsWith('.') ? 1 : 0;
    if (aHidden !== bHidden) return aHidden - bHidden;
    return a.name.localeCompare(b.name);
  });
}

/**
 * 在显式 `path` 指向的目录内执行三级优先有界 BFS，发现应交给 ripgrep 搜索的软链子目录。
 * 优先级：非隐藏真实目录 → 已发现软链目标内部（支持嵌套软链） → 隐藏真实目录。
 * 自动过滤悬空软链、软链文件、循环软链，以及已被 `.` 在同可见度下覆盖的内部互链。
 */
export async function discoverSymlinkSubdirs(
  targetRoot: string,
  options: DiscoverSymlinksOptions,
): Promise<readonly string[]> {
  const platform = options.platform ?? process.platform;
  const maxScanDirs = options.maxScanDirs ?? DEFAULT_MAX_SCAN_DIRS;
  const maxScanDepth = options.maxScanDepth ?? DEFAULT_MAX_SCAN_DEPTH;
  const resolvedRoot = resolve(targetRoot);
  const realRoot = await realpath(resolvedRoot).catch(() => resolvedRoot);
  const realRootKey = canonicalFsPath(realRoot, platform);
  const globPrefix = staticGlobPrefix(options.globFilter);

  const visitedScanDirs = new Set<string>([realRootKey]);
  const visitedSymlinkTargets = new Set<string>();
  const results: string[] = [];

  const normalQueue: ScanNode[] = [
    {
      absDir: resolvedRoot,
      relPosix: '',
      realDir: realRoot,
      realDirKey: realRootKey,
      depth: 0,
      ignoreRules: options.ignore?.rules ?? [],
    },
  ];
  const linkedQueue: ScanNode[] = [];
  const hiddenQueue: ScanNode[] = [];

  const nextNode = (): ScanNode | undefined =>
    normalQueue.shift() ?? linkedQueue.shift() ?? hiddenQueue.shift();

  let scannedDirs = 0;
  while (scannedDirs < maxScanDirs) {
    if (options.signal?.aborted) break;
    const node = nextNode();
    if (node === undefined) break;
    scannedDirs += 1;

    let entries: Dirent[];
    try {
      entries = await readdir(node.absDir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of sortEntries(entries)) {
      if (options.signal?.aborted) break;
      if (VCS_METADATA_NAMES.has(entry.name)) continue;
      const isDir = entry.isDirectory();
      const isSymlink = entry.isSymbolicLink();
      if (!isDir && !isSymlink) continue;

      const isHidden = entry.name.startsWith('.');
      if (isHidden && !options.includeHidden) continue;

      const childRelPosix = node.relPosix === '' ? entry.name : `${node.relPosix}/${entry.name}`;
      if (
        options.ignore !== undefined &&
        matchGitignoreRules(node.ignoreRules, childRelPosix, true)
      ) {
        continue;
      }

      const childAbs = join(node.absDir, entry.name);
      if (isDir) {
        if (node.depth >= maxScanDepth) continue;
        const childReal = join(node.realDir, entry.name);
        const childRealKey = appendCanonicalChild(node.realDirKey, entry.name, platform);
        if (visitedScanDirs.has(childRealKey)) continue;
        visitedScanDirs.add(childRealKey);

        let childRules = node.ignoreRules;
        if (options.ignore !== undefined) {
          const nested = await loadSubdirIgnoreRules(
            childAbs,
            childRelPosix,
            options.ignore.inGitRepo,
          );
          if (nested.length > 0) childRules = [...node.ignoreRules, ...nested];
        }
        const childNode: ScanNode = {
          absDir: childAbs,
          relPosix: childRelPosix,
          realDir: childReal,
          realDirKey: childRealKey,
          depth: node.depth + 1,
          ignoreRules: childRules,
        };
        if (isHidden || hasHiddenSegment(childRelPosix)) hiddenQueue.push(childNode);
        else normalQueue.push(childNode);
        continue;
      }

      // 符号链接 / Windows 联接点：仅接受指向有效目录且不构成循环或冗余内部互链的目标。
      const info = await stat(childAbs).catch(() => undefined);
      if (info === undefined || !info.isDirectory()) continue;
      const linkReal = await realpath(childAbs).catch(() => undefined);
      if (linkReal === undefined) continue;
      const linkRealKey = canonicalFsPath(linkReal, platform);

      // 循环检查：目标等于或包含搜索根或当前目录的真实路径。
      if (
        isWithinDirectory(realRoot, linkReal, platform) ||
        isWithinDirectory(node.realDir, linkReal, platform)
      ) {
        continue;
      }
      if (visitedSymlinkTargets.has(linkRealKey)) continue;

      // 内部互链去重：目标位于搜索根内时，仅放行可见入口指向隐藏存储池或被 glob 显式点名的别名。
      if (isWithinDirectory(linkReal, realRoot, platform)) {
        const targetRelPosix = relative(realRoot, linkReal).replaceAll('\\', '/');
        const exposesHiddenStore =
          !hasHiddenSegment(childRelPosix) && hasHiddenSegment(targetRelPosix);
        if (!exposesHiddenStore && !globExplicitlyTargets(childRelPosix, globPrefix)) {
          continue;
        }
      }

      visitedSymlinkTargets.add(linkRealKey);
      results.push(platform === 'win32' ? childRelPosix.replaceAll('/', '\\') : childRelPosix);

      if (node.depth < maxScanDepth && !visitedScanDirs.has(linkRealKey)) {
        visitedScanDirs.add(linkRealKey);
        let childRules = node.ignoreRules;
        if (options.ignore !== undefined) {
          const nested = await loadSubdirIgnoreRules(
            childAbs,
            childRelPosix,
            options.ignore.inGitRepo,
          );
          if (nested.length > 0) childRules = [...node.ignoreRules, ...nested];
        }
        linkedQueue.push({
          absDir: childAbs,
          relPosix: childRelPosix,
          realDir: linkReal,
          realDirKey: linkRealKey,
          depth: node.depth + 1,
          ignoreRules: childRules,
        });
      }
    }
  }

  return results;
}

/** 估算单个命令行参数占用的字节数（含分隔空格与引号余量）。 */
function argByteCost(arg: string): number {
  return Buffer.byteLength(arg, 'utf8') + 3;
}

/**
 * 将位置参数按字节预算切分为多批；仅首批包含当前目录 `.`，保证 `.` 只搜索一次。
 * @param symlinkTargets - 发现的软链子目录相对路径列表。
 * @param maxArgvBytes - 单批最大字节预算。
 */
export function batchSearchTargets(
  symlinkTargets: readonly string[],
  maxArgvBytes = DEFAULT_MAX_ARGV_BYTES,
): readonly (readonly string[])[] {
  if (symlinkTargets.length === 0) return [['.']];
  const batches: string[][] = [];
  let current: string[] = ['.'];
  let bytes = argByteCost('.');

  for (const target of symlinkTargets) {
    const cost = argByteCost(target);
    if (current.length > 0 && bytes + cost > maxArgvBytes) {
      batches.push(current);
      current = [target];
      bytes = cost;
    } else {
      current.push(target);
      bytes += cost;
    }
  }
  if (current.length > 0) batches.push(current);
  return batches;
}
