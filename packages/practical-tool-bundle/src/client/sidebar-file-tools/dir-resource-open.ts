/**
 * 侧栏目录文件资源打开重定向：解析本地文件资源地址并判定目录类型，
 * 目标为目录时打开或聚焦原生工作区文件 Tab 或目录浏览 Tab。
 */
import { parseFileAddress } from '@deepseek-ai/dsh-util-workspace-path';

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
