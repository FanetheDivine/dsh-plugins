/**
 * 侧边栏 Markdown 本地链接解析与打开：按文档所在目录解析相对路径，
 * 复用宿主文件资源地址与已打开标签页，并通过 `sidebarRight.openResource` 打开目标文件。
 */
import {
  fileMediaUrl,
  isAbsoluteWorkspacePath,
  resolveWorkspacePath,
} from '@deepseek-ai/dsh-util-workspace-path';

import { parseFileResourceAddress, resolveAddressAbsolutePath } from './draft-store.ts';
import type { HostServicesLike } from './hover-mention.ts';
import { readHostSessionDirectory } from './session-cwd.ts';
import type { SidebarRightLike } from './tab-title-and-close.tsx';
import { buildFileResourceAddress, findExistingTabAddress } from './text-quote-jump.ts';

let markdownLinkHost: HostServicesLike | undefined;

/** 注册或清理 Markdown 本地链接打开所用的宿主服务访问器。 */
export function installMarkdownLinkHost(host: HostServicesLike | undefined): void {
  markdownLinkHost = host;
}

/** 判断文本是否含控制字符。 */
function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** 判断路径是否为 POSIX 根路径、UNC 路径或 Windows 盘符绝对路径。 */
function isAbsoluteMarkdownPath(path: string): boolean {
  return isAbsoluteWorkspacePath(path.replace(/\\/g, '/'));
}

/** 规范化路径分隔符并折叠 `.` 与 `..` 片段，保留根前缀与大小写。 */
export function normalizeMarkdownPath(input: string): string {
  const slashPath = input.replace(/\\/g, '/');
  let prefix = '';
  let rest = slashPath;
  const drive = /^[A-Za-z]:\//.exec(slashPath);
  if (drive !== null) {
    prefix = drive[0];
    rest = slashPath.slice(3);
  } else if (slashPath.startsWith('//')) {
    prefix = '//';
    rest = slashPath.slice(2);
  } else if (slashPath.startsWith('/')) {
    prefix = '/';
    rest = slashPath.slice(1);
  }

  const parts: string[] = [];
  for (const segment of rest.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      const last = parts[parts.length - 1];
      if (last !== undefined && last !== '..') parts.pop();
      else if (prefix === '') parts.push('..');
      continue;
    }
    parts.push(segment);
  }

  if (prefix === '') return parts.join('/');
  if (prefix === '//') return parts.length === 0 ? '//' : `//${parts.join('/')}`;
  if (prefix === '/') return `/${parts.join('/')}`;
  return `${prefix}${parts.join('/')}`;
}

/** 取已规范化绝对路径的目录部分，保留末尾分隔符。 */
function dirnameMarkdownPath(path: string): string {
  const index = path.lastIndexOf('/');
  if (index < 0) return '';
  return path.slice(0, index + 1);
}

/** 将链接目标解析为绝对路径：绝对路径直接规范化，相对路径按文档目录或会话目录解析。 */
export function resolveMarkdownTargetPath(
  destination: string,
  documentPath: string | undefined,
  cwd: string | undefined,
): string {
  const raw = destination.replace(/\\/g, '/');
  if (raw === '') return '';
  if (isAbsoluteMarkdownPath(raw)) return normalizeMarkdownPath(raw);

  if (documentPath !== undefined && isAbsoluteMarkdownPath(documentPath)) {
    const base = dirnameMarkdownPath(normalizeMarkdownPath(documentPath));
    return normalizeMarkdownPath(`${base}${raw}`);
  }
  if (cwd !== undefined && isAbsoluteMarkdownPath(cwd)) {
    return normalizeMarkdownPath(resolveWorkspacePath(cwd, raw));
  }
  return normalizeMarkdownPath(raw);
}

/** 将 Markdown 图片相对路径解析为宿主文件路由 URL。 */
export function markdownImageUrl(
  base: string,
  documentPath: string | undefined,
  destination: string,
): string | undefined {
  const suffix = destination.search(/[?#]/u);
  let decoded: string;
  try {
    decoded = decodeURIComponent(suffix === -1 ? destination : destination.slice(0, suffix));
  } catch {
    return undefined;
  }
  if (decoded.length === 0) return undefined;
  const slash = decoded.replace(/\\/g, '/');
  if (!/^[a-z]:\//iu.test(slash) && /^[a-z][a-z\d+.-]*:/iu.test(slash)) return undefined;
  const target = resolveMarkdownTargetPath(decoded, documentPath, undefined);
  if (target.length === 0 || !isAbsoluteMarkdownPath(target)) return undefined;
  return fileMediaUrl(base, target);
}

/** 打开本地 Markdown 链接所需的上下文。 */
export interface OpenMarkdownLinkRequest {
  readonly destination: string;
  readonly line?: number | undefined;
  readonly sessionId?: string | undefined;
  readonly documentPath?: string | undefined;
  readonly resourceAddress?: string | undefined;
}

/** 通过宿主右侧栏打开 Markdown 本地链接目标，带行号时传导航参数。 */
export function openMarkdownFileLink(request: OpenMarkdownLinkRequest): boolean {
  const host = markdownLinkHost;
  if (host === undefined) return false;
  const destination = request.destination;
  if (destination.trim() === '' || hasControlCharacter(destination)) return false;
  const sidebarRight = host.get('sidebarRight') as SidebarRightLike | undefined;
  if (sidebarRight?.openResource === undefined) return false;

  const parsed =
    request.resourceAddress !== undefined
      ? parseFileResourceAddress(request.resourceAddress)
      : undefined;
  const sessionId = request.sessionId ?? parsed?.sessionId;
  const cwd = readHostSessionDirectory(host, sessionId);
  const documentPath =
    request.documentPath ??
    (request.resourceAddress !== undefined
      ? resolveAddressAbsolutePath(request.resourceAddress, cwd)
      : undefined);
  const targetPath = resolveMarkdownTargetPath(destination, documentPath, cwd);
  if (targetPath === '') return false;

  const address =
    (sessionId !== undefined
      ? findExistingTabAddress(sidebarRight, sessionId, cwd, targetPath)
      : undefined) ?? buildFileResourceAddress(sessionId, cwd, targetPath);
  try {
    const line = request.line;
    if (line === undefined || !Number.isSafeInteger(line) || line < 1) {
      sidebarRight.openResource(address);
    } else {
      sidebarRight.openResource(address, { params: { line } });
    }
    return true;
  } catch {
    return false;
  }
}
