// 全仓宿主依赖版本测试：校验所有 packages/* 统一通过 catalog: 锁定同一个 @deepseek-ai/dsh-* 确切版本、
// peerDependencies 下界一致、pnpm-lock.yaml 中 @deepseek-ai/* 单一版本解析且全部列入 minimumReleaseAgeExclude。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DSH_PREFIX = '@deepseek-ai/dsh-';
const DEEPSEEK_PREFIX = '@deepseek-ai/';
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

const SHARED_DEEPSEEK_PACKAGES = [
  '@deepseek-ai/cordis',
  '@deepseek-ai/cordis-plugin-loader',
  '@deepseek-ai/cordis-plugin-include',
  '@deepseek-ai/cordis-plugin-group',
  '@deepseek-ai/cosmokit',
  '@deepseek-ai/schemastery',
] as const;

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

function readLockDeepseekVersions(): {
  entries: Set<string>;
  byName: Map<string, Set<string>>;
} {
  const lock = parseYaml(readFileSync(path.join(ROOT, 'pnpm-lock.yaml'), 'utf8')) as {
    packages?: Record<string, unknown>;
  } | null;
  const entries = new Set<string>();
  const byName = new Map<string, Set<string>>();
  for (const key of Object.keys(lock?.packages ?? {})) {
    if (!key.startsWith(DEEPSEEK_PREFIX)) continue;
    entries.add(key);
    const at = key.lastIndexOf('@');
    if (at <= DEEPSEEK_PREFIX.length) continue;
    const name = key.slice(0, at);
    const ver = key.slice(at + 1);
    let set = byName.get(name);
    if (!set) {
      set = new Set<string>();
      byName.set(name, set);
    }
    set.add(ver);
  }
  return { entries, byName };
}

describe('全仓宿主依赖版本与 catalog 一致性', () => {
  const { catalog, excludes } = readWorkspaceConfig();
  const manifests = readWorkspaceManifests();
  const { entries: locked, byName: lockVersions } = readLockDeepseekVersions();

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

  it('宿主提供的非 dsh-* @deepseek-ai/* peer 依赖仅声明在 devDependencies 与 peerDependencies', () => {
    const ptb = manifests.find((m) => m.dir === 'practical-tool-bundle')?.manifest;
    const hostProvided = Object.entries(ptb?.peerDependencies ?? {}).filter(
      ([name]) => name.startsWith(DEEPSEEK_PREFIX) && !name.startsWith(DSH_PREFIX),
    );
    expect(hostProvided.map(([name]) => name)).toContain('@deepseek-ai/schemastery');
    for (const [name, range] of hostProvided) {
      expect(ptb?.dependencies?.[name], name).toBeUndefined();
      expect(ptb?.devDependencies?.[name], name).toBe('catalog:');
      expect(catalog[name], `catalog[${name}]`).toBe(range);
    }
  });

  it('lark-bridge 通过 workspace:* 依赖 dsh-plugin-meta-tools', () => {
    const lark = manifests.find((m) => m.dir === 'lark-bridge');
    expect(lark?.manifest.dependencies?.['dsh-plugin-meta-tools']).toBe('workspace:*');
  });

  it('pnpm-lock.yaml 中全部 @deepseek-ai/* 单一版本解析，dsh-* 与 cordis 族版本对齐', () => {
    expect(lockVersions.size).toBeGreaterThan(0);
    const multiVersion = [...lockVersions]
      .filter(([, vers]) => vers.size !== 1)
      .map(([name, vers]) => `${name}: ${[...vers].join(', ')}`);
    expect(multiVersion).toEqual([]);

    const mismatchedDsh = [...lockVersions]
      .filter(([name]) => name.startsWith(DSH_PREFIX))
      .filter(([, vers]) => [...vers][0] !== targetVersion)
      .map(([name, vers]) => `${name}@${[...vers][0]}`);
    expect(mismatchedDsh).toEqual([]);

    for (const name of SHARED_DEEPSEEK_PACKAGES) {
      expect(lockVersions.get(name)?.size, `${name} 缺失或存在多版本`).toBe(1);
    }
    const loaderVer = [...(lockVersions.get('@deepseek-ai/cordis-plugin-loader') ?? [])][0];
    expect([...(lockVersions.get('@deepseek-ai/cordis-plugin-include') ?? [])][0]).toBe(loaderVer);
    expect([...(lockVersions.get('@deepseek-ai/cordis-plugin-group') ?? [])][0]).toBe(loaderVer);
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
