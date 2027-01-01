/**
 * 侧栏目录文件资源打开重定向：解析本地文件资源地址并判定目录类型，
 * 目标为目录时打开或聚焦原生工作区文件 Tab 或目录浏览 Tab。
 */
import { parseFileAddress } from '@deepseek-ai/dsh-util-workspace-path';

import { apiResolvePath } from './file-ops-api.ts';
import { findExistingDirBrowserTab, isWorkspaceRootPath } from './folder-open.ts';
import { DIR_BROWSER_KIND } from './sft-styles.ts';
import type { SidebarTabRecordLike } from './tab-title-and-close.tsx';

/** 打开请求解析出的本地文件资源目标。 */
export interface FileResourceTarget {
  readonly sessionId: string | undefined;
  readonly path: string;
  readonly remote: boolean;
}

/** 路径解析服务返回的目标信息。 */
export interface ResolvedPath {
  readonly absolutePath: string;
  readonly kind: 'file' | 'directory';
  readonly workspaceRoot?: string | undefined;
}

/** 调用方传入并需要透传到新 Tab 的侧栏放置选项。 */
export interface OpenPlacement {
  readonly destination?: 'sidebar' | 'float' | undefined;
  readonly paneId?: string | undefined;
  readonly replaceTab?: string | undefined;
  readonly openMode?: string | undefined;
  readonly preferNewPane?: boolean | undefined;
  readonly revealIfOpened?: boolean | undefined;
}

/** 目录打开计划。 */
export interface DirectoryOpenPlan {
  readonly kind: 'files' | 'dsh-sft-dir-browser';
  readonly params?: { readonly dir: string } | undefined;
  readonly placement: OpenPlacement;
}

/** 侧栏打开选项最小视图，包含调用方传入的原始导航参数。 */
export interface DirResourceOpenOptions extends OpenPlacement {
  readonly params?: Record<string, unknown> | undefined;
}

/** 目录资源重定向使用的 `sidebarRight` 最小接口。 */
export interface DirResourceSidebarRight {
  readonly mounted?: { getSnapshot(): string | undefined };
  tabsIn?(sessionId: string): readonly SidebarTabRecordLike[];
  openResource?(address: string, options?: DirResourceOpenOptions): void;
  openResourceIn?(sessionId: string, address: string, options?: DirResourceOpenOptions): void;
  openTab?(kind: string, options?: DirResourceOpenOptions): void;
  openTabIn?(sessionId: string, kind: string, options?: DirResourceOpenOptions): void;
  focus?(tabId: string, options?: { readonly reveal?: boolean | undefined }): void;
}

/** 路径解析函数，默认调用宿主 `/ops/resolve`，测试可注入结果。 */
export type DirectoryPathResolver = (
  sessionId: string | undefined,
  input: string,
) => Promise<ResolvedPath | undefined>;

/** 安装目录资源重定向所需的依赖。 */
export interface DirectoryResourceRedirectDeps {
  readonly resolvePath?: DirectoryPathResolver | undefined;
}

/** 解析文件资源地址为本地目标；非文件资源或非法地址返回 undefined，远程目标标记 remote。 */
export function parseLocalFileResourceTarget(
  address: string,
  fallbackSessionId: string | undefined,
): FileResourceTarget | undefined {
  const parsed = parseFileAddress(address);
  if (parsed === undefined) return undefined;
  if (parsed.scope === 'session') {
    return {
      sessionId: parsed.sessionId,
      path: parsed.path,
      remote: parsed.hostId !== undefined,
    };
  }
  return {
    sessionId: fallbackSessionId,
    path: parsed.path,
    remote: false,
  };
}

/** 从打开选项提取需要透传到新 Tab 的放置字段。 */
export function buildOpenPlacement(options: DirResourceOpenOptions = {}): OpenPlacement {
  return {
    ...(options.destination === undefined ? {} : { destination: options.destination }),
    ...(options.paneId === undefined ? {} : { paneId: options.paneId }),
    ...(options.replaceTab === undefined ? {} : { replaceTab: options.replaceTab }),
    ...(options.openMode === undefined ? {} : { openMode: options.openMode }),
    ...(options.preferNewPane === undefined ? {} : { preferNewPane: options.preferNewPane }),
    ...(options.revealIfOpened === undefined ? {} : { revealIfOpened: options.revealIfOpened }),
  };
}

/** 按工作区根目录与普通目录生成侧栏打开计划。 */
export function createDirectoryOpenPlan(
  resolved: ResolvedPath,
  options: DirResourceOpenOptions = {},
): DirectoryOpenPlan {
  const placement = buildOpenPlacement(options);
  if (
    resolved.workspaceRoot !== undefined &&
    isWorkspaceRootPath(resolved.absolutePath, resolved.workspaceRoot)
  ) {
    return { kind: 'files', placement };
  }
  return {
    kind: DIR_BROWSER_KIND,
    params: { dir: resolved.absolutePath },
    placement,
  };
}

/** 默认路径解析器：调用宿主 `/ops/resolve` 获取目标类型。 */
async function defaultResolvePath(
  sessionId: string | undefined,
  input: string,
): Promise<ResolvedPath | undefined> {
  const res = await apiResolvePath(sessionId, input);
  if (!res.ok) return undefined;
  return {
    absolutePath: res.absolutePath,
    kind: res.kind,
    ...(res.workspaceRoot === undefined ? {} : { workspaceRoot: res.workspaceRoot }),
  };
}

/** 打开目录浏览 Tab 或聚焦同目录已有 Tab。 */
function openResolvedDirectory(
  sidebarRight: DirResourceSidebarRight,
  sessionId: string | undefined,
  resolved: ResolvedPath,
  options: DirResourceOpenOptions | undefined,
): void {
  const plan = createDirectoryOpenPlan(resolved, options);
  if (plan.kind === DIR_BROWSER_KIND) {
    const existing = findExistingDirBrowserTab(sidebarRight, sessionId, resolved.absolutePath);
    if (existing !== undefined) {
      sidebarRight.focus?.(existing.id, { reveal: true });
      return;
    }
  }
  const tabOptions: DirResourceOpenOptions = {
    ...plan.placement,
    ...(plan.params === undefined ? {} : { params: plan.params }),
  };
  if (
    sessionId !== undefined &&
    sessionId.trim() !== '' &&
    typeof sidebarRight.openTabIn === 'function'
  ) {
    sidebarRight.openTabIn(sessionId, plan.kind, tabOptions);
  } else {
    sidebarRight.openTab?.(plan.kind, tabOptions);
  }
}

/** 调度一次文件资源打开：目录改道到目录浏览，其余情况调用宿主原打开方法。 */
function scheduleFileResourceOpen(
  sidebarRight: DirResourceSidebarRight,
  target: FileResourceTarget,
  options: DirResourceOpenOptions | undefined,
  resolvePath: DirectoryPathResolver,
  openOriginal: () => void,
): void {
  void (async () => {
    let resolved: ResolvedPath | undefined;
    try {
      const input = target.path.trim() === '' ? '.' : target.path;
      resolved = await resolvePath(target.sessionId, input);
    } catch {
      resolved = undefined;
    }
    if (resolved !== undefined && resolved.kind === 'directory') {
      openResolvedDirectory(sidebarRight, target.sessionId, resolved, options);
      return;
    }
    try {
      openOriginal();
    } catch {
      // 宿主原打开流程抛错时保持异步链路无未处理异常
    }
  })();
}

/** 读取侧栏当前挂载会话，读取失败时返回 undefined。 */
function readMountedSessionId(sidebarRight: DirResourceSidebarRight): string | undefined {
  try {
    return sidebarRight.mounted?.getSnapshot?.();
  } catch {
    return undefined;
  }
}

/** 写入并校验实例方法包装，返回幂等还原函数；不可写时返回 undefined。 */
function patchSidebarMethod(
  sidebarRight: DirResourceSidebarRight,
  key: 'openResource' | 'openResourceIn',
  replacement: unknown,
): (() => void) | undefined {
  const ownDescriptor = Object.getOwnPropertyDescriptor(sidebarRight, key);
  if (
    ownDescriptor !== undefined &&
    ownDescriptor.writable !== true &&
    ownDescriptor.set === undefined &&
    ownDescriptor.configurable !== true
  ) {
    return undefined;
  }
  let wrote = false;
  try {
    wrote = Reflect.set(sidebarRight, key, replacement);
  } catch {
    return undefined;
  }
  if (!wrote || Object.getOwnPropertyDescriptor(sidebarRight, key)?.value !== replacement) {
    return undefined;
  }
  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    if (Object.getOwnPropertyDescriptor(sidebarRight, key)?.value !== replacement) return;
    try {
      if (ownDescriptor !== undefined) {
        Object.defineProperty(sidebarRight, key, ownDescriptor);
      } else {
        Reflect.deleteProperty(sidebarRight, key);
      }
    } catch {
      // 宿主对象变为不可写或密封时保持现状
    }
  };
}

/**
 * 在 `sidebarRight` 上可逆安装目录资源打开重定向。
 * 非文件资源地址同步交给宿主原方法，本地文件资源地址异步判定目录类型后改道或原样打开。
 */
export function installDirectoryResourceRedirect(
  sidebarRight: DirResourceSidebarRight | undefined,
  deps: DirectoryResourceRedirectDeps = {},
): () => void {
  if (typeof sidebarRight !== 'object' || sidebarRight === null) return () => undefined;
  const resolvePath = deps.resolvePath ?? defaultResolvePath;
  const restores: Array<() => void> = [];

  if (typeof sidebarRight.openResource === 'function') {
    const original = sidebarRight.openResource;
    const patched = function patchedOpenResource(
      this: unknown,
      address: string,
      options?: DirResourceOpenOptions,
    ): void {
      const target = parseLocalFileResourceTarget(address, readMountedSessionId(sidebarRight));
      if (target === undefined || target.remote) {
        original.call(sidebarRight, address, options);
        return;
      }
      scheduleFileResourceOpen(sidebarRight, target, options, resolvePath, () => {
        original.call(sidebarRight, address, options);
      });
    };
    const restore = patchSidebarMethod(sidebarRight, 'openResource', patched);
    if (restore !== undefined) restores.push(restore);
  }

  if (typeof sidebarRight.openResourceIn === 'function') {
    const original = sidebarRight.openResourceIn;
    const patched = function patchedOpenResourceIn(
      this: unknown,
      sessionId: string,
      address: string,
      options?: DirResourceOpenOptions,
    ): void {
      const target = parseLocalFileResourceTarget(address, sessionId);
      if (target === undefined || target.remote) {
        original.call(sidebarRight, sessionId, address, options);
        return;
      }
      scheduleFileResourceOpen(sidebarRight, target, options, resolvePath, () => {
        original.call(sidebarRight, sessionId, address, options);
      });
    };
    const restore = patchSidebarMethod(sidebarRight, 'openResourceIn', patched);
    if (restore !== undefined) restores.push(restore);
  }

  return () => {
    for (const restore of restores.splice(0)) restore();
  };
}
