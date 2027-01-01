// 包内容回归测试：pnpm pack 校验 tarball 进出包边界、无 .d.ts、压缩构建、workspace:* 改写为确切版本号、无 lark-cli 与 exports 一致性。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { assertFreshDist, expectedBuildProducts } from './support/dist-freshness.ts';

/** 当前包目录（tests/ 的上一级）。 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 禁止进入发布 tarball 的内部开发目录前缀。 */
const FORBIDDEN_PREFIXES = [
  'src/',
  'tests/',
  'scripts/',
  'rdt/',
  'specs/',
  '.specify/',
  '.agents/',
] as const;

interface PackageManifest {
  exports?: Record<string, unknown>;
  dependencies?: Record<string, string>;
  scripts?: Record<string, string>;
}

function readManifest(): PackageManifest {
  return JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as PackageManifest;
}

function readMetaToolsVersion(): string {
  const metaPkg = JSON.parse(
    readFileSync(path.join(ROOT, '..', 'meta-tools', 'package.json'), 'utf8'),
  ) as { version?: string };
  if (!metaPkg.version) throw new Error('无法读取 packages/meta-tools/package.json 版本号');
  return metaPkg.version;
}

function declaredStaticExportPaths(pkg: PackageManifest): string[] {
  const out = new Set<string>();
  const visit = (value: unknown): void => {
    if (typeof value === 'string') {
      const normalized = value.replace(/^\.\//, '');
      if (!normalized.includes('*')) out.add(normalized);
      return;
    }
    if (value !== null && typeof value === 'object') {
      for (const child of Object.values(value as Record<string, unknown>)) visit(child);
    }
  };
  visit(pkg.exports);
  return [...out];
}

function requiredPackedFiles(pkg: PackageManifest): string[] {
  const set = new Set<string>([
    ...expectedBuildProducts(ROOT),
    ...declaredStaticExportPaths(pkg),
    'cordis.patch.yml',
    'README.md',
    'icon.svg',
    'locale/en.json',
    'locale/zh.json',
    'rows/lark-super-agent/icon.svg',
    'rows/lark-super-agent/locale/en.json',
    'rows/lark-super-agent/locale/zh.json',
    'rows/sa-dispatch/icon.svg',
    'rows/sa-dispatch/locale/en.json',
    'rows/sa-dispatch/locale/zh.json',
  ]);
  return [...set].sort();
}

/** 使用 pnpm pack 生成临时 tarball，读取文件列表与重写后的 package.json。 */
function inspectPnpmPack(): { paths: Set<string>; packedManifest: PackageManifest } {
  assertFreshDist(ROOT);
  const outDir = mkdtempSync(path.join(tmpdir(), 'dsh-lark-pack-'));
  try {
    const packRes =
      process.platform === 'win32'
        ? spawnSync('cmd.exe', ['/d', '/s', '/c', `pnpm pack --pack-destination "${outDir}"`], {
            cwd: ROOT,
            encoding: 'utf8',
            maxBuffer: 20 * 1024 * 1024,
            windowsVerbatimArguments: true,
          })
        : spawnSync('pnpm', ['pack', '--pack-destination', outDir], {
            cwd: ROOT,
            encoding: 'utf8',
            maxBuffer: 20 * 1024 * 1024,
          });
    if (packRes.status !== 0) {
      throw new Error(
        `pnpm pack 失败 (status=${String(packRes.status)})：${String(packRes.stderr || packRes.stdout || packRes.error?.message || '未知错误')}`,
      );
    }
    const tgzName = readdirSync(outDir).find((f) => f.endsWith('.tgz'));
    if (!tgzName) throw new Error('pnpm pack 未生成 .tgz 产物');
    const tgzPath = path.join(outDir, tgzName);

    const listRes = spawnSync('tar', ['-tzf', tgzPath], {
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
    });
    if (listRes.status !== 0) {
      throw new Error(`tar -tzf 失败：${String(listRes.stderr ?? '')}`);
    }
    const paths = new Set(
      listRes.stdout
        .split(/\r?\n/)
        .map((line) => line.trim().replace(/^package\//, ''))
        .filter(Boolean),
    );

    const pkgRes = spawnSync('tar', ['-xOzf', tgzPath, 'package/package.json'], {
      encoding: 'utf8',
      maxBuffer: 5 * 1024 * 1024,
    });
    if (pkgRes.status !== 0) {
      throw new Error(`读取 tarball 内 package.json 失败：${String(pkgRes.stderr ?? '')}`);
    }
    const packedManifest = JSON.parse(pkgRes.stdout) as PackageManifest;
    return { paths, packedManifest };
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}

describe('npm 包内容（pnpm pack）', () => {
  const manifest = readManifest();

  it('tarball 含全部构建产物、无 .d.ts、开启压缩且不含内部开发目录', () => {
    const { paths: packed } = inspectPnpmPack();
    const missing = requiredPackedFiles(manifest).filter((file) => !packed.has(file));
    expect(missing).toEqual([]);

    const forbidden = [...packed].filter((file) =>
      FORBIDDEN_PREFIXES.some((prefix) => file.startsWith(prefix)),
    );
    expect(forbidden).toEqual([]);
    expect(existsSync(path.join(ROOT, 'dist', 'client.css'))).toBe(false);

    const dtsFiles = [...packed].filter(
      (file) => file.endsWith('.d.ts') || file.endsWith('.d.ts.map'),
    );
    expect(dtsFiles).toEqual([]);
    expect(manifest.scripts?.build).toContain('--minify');
    expect(manifest.scripts?.dev).not.toContain('--minify');
  }, 30_000);

  it('清单与 tarball 不携带 lark-cli，且 workspace:* 打包后改写为 dsh-plugin-meta-tools 确切版本', () => {
    expect(manifest.dependencies?.['@larksuite/cli']).toBeUndefined();
    expect(manifest.dependencies?.['dsh-plugin-meta-tools']).toBe('workspace:*');

    const { paths: packed, packedManifest } = inspectPnpmPack();
    expect(packedManifest.dependencies?.['dsh-plugin-meta-tools']).toBe(readMetaToolsVersion());
    expect(JSON.stringify(packedManifest)).not.toContain('"workspace:');
    expect(JSON.stringify(packedManifest)).not.toContain('"catalog:');

    const forbidden = [...packed].filter(
      (file) =>
        file.startsWith('node_modules/@larksuite/cli/') ||
        /(^|\/)lark-cli(?:\.exe)?$/i.test(file) ||
        /(^|\/)(?:\.lark-cli|lark-cli-cache)(?:\/|$)/i.test(file) ||
        /lark-cli.*\.(?:zip|tgz|tar|gz)$/i.test(file),
    );
    expect(forbidden).toEqual([]);
  }, 30_000);
});
