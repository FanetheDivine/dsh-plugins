/**
 * 文件树新建路径自动展开控制器：
 * 提供跨平台新建路径目录链纯函数派生与筛选，并在宿主原生文件树挂载新层级后逐级展开至目标路径。
 */
import { normalizePosixPath, pathCompareKey } from './draft-store.ts';

/** 原生文件树异步等待挂载新层级并展开的安全超时上限（毫秒）。 */
const DEFAULT_EXPAND_TIMEOUT_MS = 5000;

/** 当前活跃的原生文件树展开任务清理集合。 */
const activeExpandDisposers = new Set<() => void>();

/**
 * 计算新建文件或文件夹后需要展开的目录链（由浅入深、规范化去重）。
 * 新建文件止步于直接父目录，新建文件夹包含该新建文件夹自身。
 */
export function computeCreatedExpandDirs(
  parentPath: string,
  createdPath: string,
  kind: 'file' | 'directory',
): string[] {
  const normParent = normalizePosixPath(parentPath.trim());
  const normCreated = normalizePosixPath(createdPath.trim());
  if (normParent === '' || normCreated === '') return [];

  const parentKey = pathCompareKey(normParent);
  const createdKey = pathCompareKey(normCreated);
  if (createdKey === parentKey) {
    return kind === 'directory' ? [normCreated] : [];
  }

  const keyPrefix = parentKey.endsWith('/') ? parentKey : `${parentKey}/`;
  if (!createdKey.startsWith(keyPrefix)) return [];

  const prefixLen = normParent.endsWith('/') ? normParent.length : normParent.length + 1;
  const rel = normCreated.slice(prefixLen);
  const segments = rel.split('/').filter((seg) => seg.length > 0);
  const canonicalParent = normCreated.slice(0, normParent.length);

  const result: string[] = [canonicalParent];
  const limit = kind === 'directory' ? segments.length : Math.max(0, segments.length - 1);
  let cursor = canonicalParent === '/' ? '' : canonicalParent.replace(/\/+$/, '');
  for (let i = 0; i < limit; i += 1) {
    cursor = `${cursor}/${segments[i]}`;
    result.push(cursor);
  }
  return result;
}

/** 过滤并去重出严格位于指定树根之下的待展开子孙目录列表（保留由浅入深顺序）。 */
export function filterDescendantExpandDirs(
  rootDir: string,
  expandDirs: readonly string[],
): string[] {
  const normRoot = normalizePosixPath(rootDir.trim());
  if (normRoot === '' || expandDirs.length === 0) return [];
  const rootKey = pathCompareKey(normRoot);
  const prefix = rootKey.endsWith('/') ? rootKey : `${rootKey}/`;

  const seen = new Set<string>();
  const filtered: string[] = [];
  for (const raw of expandDirs) {
    const norm = normalizePosixPath(raw.trim());
    if (norm === '') continue;
    const key = pathCompareKey(norm);
    if (key === rootKey || !key.startsWith(prefix) || seen.has(key)) continue;
    seen.add(key);
    filtered.push(norm);
  }
  return filtered;
}

/** 将待展开目录链中的严格子孙目录合并进目录浏览 Tab 的 `expanded` 状态列表。 */
export function mergeExpandedDirs(
  currentExpanded: readonly string[],
  rootDir: string,
  expandDirs: readonly string[],
): readonly string[] {
  const candidates = filterDescendantExpandDirs(rootDir, expandDirs);
  if (candidates.length === 0) return currentExpanded;

  const seen = new Set(currentExpanded.map(pathCompareKey));
  const added: string[] = [];
  for (const candidate of candidates) {
    const key = pathCompareKey(candidate);
    if (!seen.has(key)) {
      seen.add(key);
      added.push(candidate);
    }
  }
  if (added.length === 0) return currentExpanded;
  return [...currentExpanded, ...added];
}

/** 在给定树容器内按路径比对键查找对应的目录行。 */
function findDirectoryRowInBody(body: Element, targetKey: string): HTMLLIElement | undefined {
  const rows = body.querySelectorAll<HTMLLIElement>(
    'li[data-files-entry="directory"][data-files-path]',
  );
  for (const row of rows) {
    const attr = row.getAttribute('data-files-path');
    if (attr !== null && pathCompareKey(attr) === targetKey) {
      return row;
    }
  }
  return undefined;
}

/** 为单个原生常规树容器启动逐级展开观察任务。 */
function expandSingleNativeTree(
  body: Element,
  expandDirs: readonly string[],
  timeoutMs: number,
): void {
  const rootAttr = body.closest('[data-files-root]')?.getAttribute('data-files-root') ?? '';
  const targets =
    rootAttr.trim() !== ''
      ? filterDescendantExpandDirs(rootAttr, expandDirs)
      : (() => {
          const seen = new Set<string>();
          const out: string[] = [];
          for (const raw of expandDirs) {
            const norm = normalizePosixPath(raw.trim());
            if (norm === '') continue;
            const key = pathCompareKey(norm);
            if (!seen.has(key)) {
              seen.add(key);
              out.push(norm);
            }
          }
          return out;
        })();

  if (targets.length === 0) return;

  const targetKeys = targets.map(pathCompareKey);
  const clickedKeys = new Set<string>();
  let settled = false;
  let observer: MutationObserver | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const cleanup = (): void => {
    if (settled) return;
    settled = true;
    observer?.disconnect();
    observer = undefined;
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    activeExpandDisposers.delete(cleanup);
  };

  const step = (): boolean => {
    if (settled || !body.isConnected) return true;
    if (body.getAttribute('data-files-view') !== 'tree') return false;

    for (const key of targetKeys) {
      const row = findDirectoryRowInBody(body, key);
      if (row === undefined) return false;
      const btn = row.querySelector<HTMLButtonElement>(':scope > div > button[aria-expanded]');
      if (btn === null) return false;
      const expandedAttr = btn.getAttribute('aria-expanded');
      if (expandedAttr === 'true') continue;
      if (expandedAttr === 'false') {
        if (!clickedKeys.has(key)) {
          clickedKeys.add(key);
          btn.click();
        }
        if (btn.getAttribute('aria-expanded') !== 'true') return false;
      }
    }
    return true;
  };

  if (step()) return;

  activeExpandDisposers.add(cleanup);
  if (typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(() => {
      if (step()) cleanup();
    });
    observer.observe(body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-expanded', 'data-files-path', 'data-files-view'],
    });
  }
  timer = setTimeout(cleanup, timeoutMs);
}

/**
 * 在全部已挂载的宿主原生文件树（含「文件」Tab 与预览旁 `FileNavigator`）中逐级展开指定路径。
 * 跳过插件自管的目录浏览 Tab（其通过 `subscribeTreeChange` 直接合并 React `expanded` 状态）。
 */
export function expandNativeTreePaths(
  expandDirs: readonly string[],
  timeoutMs: number = DEFAULT_EXPAND_TIMEOUT_MS,
): void {
  if (typeof document === 'undefined' || expandDirs.length === 0) return;
  const bodies = document.querySelectorAll<HTMLElement>(
    '[data-files-body][data-files-view="tree"]',
  );
  for (const body of bodies) {
    if (body.closest('[data-dsh-sft-dir-page]') !== null) continue;
    expandSingleNativeTree(body, expandDirs, timeoutMs);
  }
}

/** 中止并清理全部进行中的原生文件树展开观察器与定时器。 */
export function disposeTreePathExpander(): void {
  for (const cleanup of [...activeExpandDisposers]) {
    cleanup();
  }
  activeExpandDisposers.clear();
}
