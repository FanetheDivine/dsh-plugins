/**
 * 宿主包的运行时解析：从运行中的 DSH 安装定位并动态导入 `@deepseek-ai/*` 包。
 */

import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** 宿主安装目录的候选：环境变量优先，其次从 CLI 入口向上找 `@deepseek-ai/dsh` 包。 */
function installAnchors(): string[] {
  const anchors: string[] = [];
  const fromEnv = process.env.DSH_INSTALL_DIR;
  if (fromEnv !== undefined && fromEnv !== '') anchors.push(fromEnv);
  const entry = process.argv[1];
  if (entry !== undefined) {
    let dir = dirname(entry);
    while (true) {
      const manifest = join(dir, 'package.json');
      if (existsSync(manifest)) {
        try {
          const parsed: unknown = JSON.parse(readFileSync(manifest, 'utf8'));
          if ((parsed as { name?: unknown }).name === '@deepseek-ai/dsh') anchors.push(dir);
        } catch {
          // 无法解析的清单不参与锚点选择。
        }
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return [...new Set(anchors)];
}

/** Cordis 插件：带 `apply` 的模块命名空间，或类插件构造函数。 */
export type HostPluginLike = object | ((...args: never[]) => unknown);

/**
 * 从动态导入的模块中提取可交给 Cordis 的插件本体。
 * @param module - 动态导入的模块命名空间。
 * @returns 插件函数、带 `apply` 的模块或默认导出的插件；都不是时返回 undefined。
 */
export function hostPluginOf(module: unknown): HostPluginLike | undefined {
  if (typeof module === 'function') return module as HostPluginLike;
  if (typeof module !== 'object' || module === null) return undefined;
  const record = module as { apply?: unknown; default?: unknown };
  if (typeof record.apply === 'function') return module as HostPluginLike;
  if (typeof record.default === 'function') return record.default as HostPluginLike;
  if (typeof record.default === 'object' && record.default !== null) {
    const fallback = record.default as { apply?: unknown };
    if (typeof fallback.apply === 'function') return record.default as HostPluginLike;
  }
  return undefined;
}

/**
 * 从运行中的 DSH 安装解析一个宿主包并动态导入。
 * @param specifier - 包名。
 * @returns 模块命名空间；解析与导入都失败时返回 undefined。
 */
export async function importFromInstall(specifier: string): Promise<unknown> {
  for (const anchor of installAnchors()) {
    try {
      const require = createRequire(join(anchor, 'package.json'));
      const resolved = require.resolve(specifier);
      return await import(pathToFileURL(resolved).href);
    } catch {
      // 换下一个锚点。
    }
  }
  try {
    return await import(specifier);
  } catch {
    return undefined;
  }
}
