// 全仓宿主依赖版本测试：校验所有 packages/* 统一通过 catalog: 锁定同一个 @deepseek-ai/dsh-* 确切版本、
// peerDependencies 声明一致下界，且 pnpm-lock.yaml 中全部 @deepseek-ai/* 均列入 minimumReleaseAgeExclude。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DSH_PREFIX = '@deepseek-ai/dsh-';
const DEEPSEEK_PREFIX = '@deepseek-ai/';
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

interface PackageManifest {
  name?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

interface WorkspaceConfig {
  catalog?: Record<string, string>;
  minimumReleaseAgeExclude?: unknown;
}

function readWorkspaceConfig(): {
  catalog: Record<string, string>;
  excludes: string[];
} {
  const doc = parseYaml(
    readFileSync(path.join(ROOT, 'pnpm-workspace.yaml'), 'utf8'),
  ) as WorkspaceConfig | null;
  const catalog: Record<string, string> = {};
  for (const [k, v] of Object.entries(doc?.catalog ?? {})) {
    if (typeof v === 'string') catalog[k] = v;
  }
  const excludes = Array.isArray(doc?.minimumReleaseAgeExclude)
    ? doc.minimumReleaseAgeExclude.filter((e): e is string => typeof e === 'string')
    : [];
  return { catalog, excludes };
}

function readWorkspaceManifests(): Array<{ dir: string; manifest: PackageManifest }> {
  const packagesDir = path.join(ROOT, 'packages');
  const out: Array<{ dir: string; manifest: PackageManifest }> = [];
  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pkgPath = path.join(packagesDir, entry.name, 'package.json');
    if (!existsSync(pkgPath)) continue;
    out.push({
      dir: entry.name,
      manifest: JSON.parse(readFileSync(pkgPath, 'utf8')) as PackageManifest,
    });
  }
  return out;
}

function readLockedDeepseekPackages(): Set<string> {
  const lock = parseYaml(readFileSync(path.join(ROOT, 'pnpm-lock.yaml'), 'utf8')) as {
    packages?: Record<string, unknown>;
  };
  const entries = new Set<string>();
  for (const key of Object.keys(lock.packages ?? {})) {
    if (key.startsWith(DEEPSEEK_PREFIX)) entries.add(key);
  }
  return entries;
}

describe('全仓宿主依赖版本与 catalog 一致性', () => {
  const { catalog, excludes } = readWorkspaceConfig();
  const manifests = readWorkspaceManifests();
  const locked = readLockedDeepseekPackages();

  const catalogDshVersions = new Set(
    Object.entries(catalog)
      .filter(([name]) => name.startsWith(DSH_PREFIX))
      .map(([, ver]) => ver),
  );
  const [targetVersion] = [...catalogDshVersions];

  it('catalog 中全部 @deepseek-ai/dsh-* 锁定为同一个确切版本', () => {
    expect(catalogDshVersions.size).toBe(1);
    expect(targetVersion).toMatch(EXACT_VERSION);
  });

  it('所有子包直接依赖的 @deepseek-ai/dsh-* 均通过 catalog: 引用且解析版本一致', () => {
    expect(manifests.length).toBeGreaterThan(0);
    for (const { dir, manifest } of manifests) {
      for (const field of ['dependencies', 'devDependencies', 'optionalDependencies'] as const) {
        for (const [name, raw] of Object.entries(manifest[field] ?? {})) {
          if (!name.startsWith(DSH_PREFIX)) continue;
          expect(raw, `${dir}.${field}.${name}`).toBe('catalog:');
          expect(catalog[name], `catalog[${name}]`).toBe(targetVersion);
        }
      }
      for (const [name, range] of Object.entries(manifest.peerDependencies ?? {})) {
        if (!name.startsWith(DSH_PREFIX)) continue;
        expect(range, `${dir}.peerDependencies.${name}`).toBe(`>=${targetVersion}`);
      }
    }
  });

  it('lark-bridge 通过 workspace:* 依赖 dsh-plugin-meta-tools', () => {
    const lark = manifests.find((m) => m.dir === 'lark-bridge');
    expect(lark?.manifest.dependencies?.['dsh-plugin-meta-tools']).toBe('workspace:*');
  });

  it('pnpm-lock.yaml 中全部 @deepseek-ai/* 均列入 minimumReleaseAgeExclude 且无旧版本残留', () => {
    const excludeSet = new Set(excludes);
    const missing = [...locked].filter((entry) => !excludeSet.has(entry));
    expect(missing).toEqual([]);

    const stale = excludes.filter((entry) => {
      if (!entry.startsWith(DEEPSEEK_PREFIX)) return false;
      if (!locked.has(entry)) return true;
      return (
        entry.startsWith(DSH_PREFIX) &&
        targetVersion !== undefined &&
        !entry.endsWith(`@${targetVersion}`)
      );
    });
    expect(stale).toEqual([]);
  });
});
