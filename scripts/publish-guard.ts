#!/usr/bin/env node
// registry 版本查询：判断目标包的 name@version 是否已发布，供 CI 跳过重复发布。关键导出：isVersionPublished、FetchLike。
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolvePackageDir } from './release-archive.ts';

/** registry 根地址，只在测试中通过参数替换 fetch 实现。 */
const REGISTRY = 'https://registry.npmjs.org';

/** 精简元数据响应，体积小于完整文档。 */
const ACCEPT = 'application/vnd.npm.install-v1+json';

/** 帮助文本。 */
const HELP = [
  '查询 npm registry 是否已存在目标包声明的 name@version，输出 exists=true|false。',
  '用法: node scripts/publish-guard.ts [--pkg <短名|包名>] [-h | --help]',
].join('\n');

/** 最小 fetch 响应接口。 */
export interface FetchResponseLike {
  status: number;
  ok: boolean;
  json(): Promise<unknown>;
}

/** 最小 fetch 函数签名。 */
export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string> },
) => Promise<FetchResponseLike>;

/** 查询 registry 是否已有 `name@version`；包不存在返回 false，其它异常抛出。 */
export async function isVersionPublished(
  name: string,
  version: string,
  fetchImpl: FetchLike = fetch,
): Promise<boolean> {
  const url = `${REGISTRY}/${encodeURIComponent(name)}`;
  const res = await fetchImpl(url, { headers: { accept: ACCEPT } });
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`registry 查询失败：${url} 返回 HTTP ${res.status}`);
  const doc = (await res.json()) as { versions?: Record<string, unknown> } | null;
  return Object.hasOwn(doc?.versions ?? {}, version);
}

/** 规范化脚本路径以安全判断是否作为主入口直接执行。 */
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

async function main(): Promise<void> {
  let pkgSelector: string | undefined;
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '-h' || arg === '--help') {
      process.stdout.write(`${HELP}\n`);
      return;
    }
    if (arg === '--pkg') {
      const value = args[i + 1];
      if (!value) {
        process.stderr.write('ERROR: [publish-guard] --pkg 需要参数\n');
        process.exit(1);
      }
      pkgSelector = value;
      i += 1;
    } else {
      process.stderr.write(`ERROR: [publish-guard] unknown argument: ${arg}\n`);
      process.exit(1);
    }
  }

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const pkgDir = pkgSelector ? resolvePackageDir(repoRoot, pkgSelector) : process.cwd();
  const pkg = JSON.parse(readFileSync(path.join(pkgDir, 'package.json'), 'utf8')) as {
    name?: unknown;
    version?: unknown;
  };
  if (
    typeof pkg.name !== 'string' ||
    !pkg.name ||
    typeof pkg.version !== 'string' ||
    !pkg.version
  ) {
    process.stderr.write('ERROR: [publish-guard] package.json 缺少合法的 name 或 version 字段\n');
    process.exit(1);
  }
  const exists = await isVersionPublished(pkg.name, pkg.version);
  process.stdout.write(`exists=${String(exists)}\n`);
}

if (isMainEntry(import.meta.url)) {
  await main();
}
