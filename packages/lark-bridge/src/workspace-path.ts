/** 工作区路径：统一 Linux 风格表示、平台比较与 Host 原生路径转换。 */
import { normalizeWorkspacePath, sameWorkspacePath } from './client/workspace-path.ts';

export { normalizeWorkspacePath, sameWorkspacePath };

/** 在 Host 边界把归一化路径转换为当前平台的原生形式。 */
export function toHostWorkspacePath(
  value: string,
  platform: NodeJS.Platform = process.platform,
): string {
  const normalized = normalizeWorkspacePath(value);
  if (platform !== 'win32') return normalized;
  const drive = /^\/([A-Za-z])(?:\/(.*))?$/.exec(normalized);
  if (drive !== null) {
    return `${drive[1]?.toUpperCase()}:${drive[2] === undefined ? '/' : `/${drive[2]}`}`;
  }
  if (normalized.startsWith('//')) return `\\\\${normalized.slice(2).replaceAll('/', '\\')}`;
  return normalized;
}
