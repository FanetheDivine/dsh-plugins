// 受影响包计算单测：覆盖单包变更、上游依赖反向传导、删包全仓触发、根配置与 .changeset 触发、包路径解析、changeset 解析与 Step Summary 渲染。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  computeAffected,
  formatGitHubSummary,
  parseChangesetFrontmatter,
  readPendingChangesets,
  resolvePackageDir,
  type WorkspacePackage,
} from '../scripts/affected.ts';

const PACKAGES: readonly WorkspacePackage[] = [
  { dir: 'better-mcp', name: 'dsh-plugin-better-mcp', private: false, workspaceDeps: [] },
  {
    dir: 'lark-bridge',
    name: 'dsh-plugin-lark-bridge',
    private: false,
    workspaceDeps: ['dsh-plugin-meta-tools'],
  },
  { dir: 'meta-tools', name: 'dsh-plugin-meta-tools', private: false, workspaceDeps: [] },
  {
    dir: 'practical-tool-bundle',
    name: 'dsh-plugin-practical-tool-bundle',
    private: false,
    workspaceDeps: [],
  },
  { dir: 'skill-folder', name: 'dsh-plugin-skill-folder', private: false, workspaceDeps: [] },
  { dir: 'template', name: 'dsh-plugin-template', private: true, workspaceDeps: [] },
];

describe('computeAffected', () => {
  it('空变更列表不触发任何任务', () => {
    expect(computeAffected([], PACKAGES)).toEqual({
      runRoot: false,
      allPackages: false,
      packages: [],
    });
  });

  it('修改单个叶包仅触发该包本身', () => {
    const res = computeAffected(['packages/skill-folder/src/index.ts'], PACKAGES);
    expect(res).toEqual({
      runRoot: false,
      allPackages: false,
      packages: [{ dir: 'skill-folder', name: 'dsh-plugin-skill-folder' }],
    });
  });

  it('修改 meta-tools 自动联动依赖它的 lark-bridge', () => {
    const res = computeAffected(['packages/meta-tools/src/index.ts'], PACKAGES);
    expect(res).toEqual({
      runRoot: false,
      allPackages: false,
      packages: [
        { dir: 'lark-bridge', name: 'dsh-plugin-lark-bridge' },
        { dir: 'meta-tools', name: 'dsh-plugin-meta-tools' },
      ],
    });
  });

  it('修改包内 rdt/ 脚本同时触发该包与根级脚本类型检查', () => {
    const res = computeAffected(['packages/better-mcp/rdt/run-test.ts'], PACKAGES);
    expect(res.runRoot).toBe(true);
    expect(res.allPackages).toBe(false);
    expect(res.packages).toEqual([{ dir: 'better-mcp', name: 'dsh-plugin-better-mcp' }]);
  });

  it('删除整个包目录或变更未知 packages/<dir>/ 路径触发全仓校验', () => {
    const res = computeAffected(['packages/removed-plugin/package.json'], PACKAGES);
    expect(res.runRoot).toBe(true);
    expect(res.allPackages).toBe(true);
    expect(res.packages).toEqual(PACKAGES.map((pkg) => ({ dir: pkg.dir, name: pkg.name })));
  });

  it('packages/ 根目录散落文件仅触发根级校验', () => {
    const res = computeAffected(['packages/README.md'], PACKAGES);
    expect(res).toEqual({
      runRoot: true,
      allPackages: false,
      packages: [],
    });
  });

  it('修改根级依赖或公共配置触发全仓包校验', () => {
    for (const file of [
      'pnpm-workspace.yaml',
      'pnpm-lock.yaml',
      'biome.json',
      'tsconfig.base.json',
    ]) {
      const res = computeAffected([file], PACKAGES);
      expect(res.runRoot, file).toBe(true);
      expect(res.allPackages, file).toBe(true);
      expect(res.packages.length, file).toBe(PACKAGES.length);
    }
  });

  it('仅修改根级脚本、工作流、文档或 .changeset/ 只跑根级校验', () => {
    const res = computeAffected(
      ['.specify/constitution.md', 'docs/development.md', '.changeset/fix-foo.md'],
      PACKAGES,
    );
    expect(res).toEqual({
      runRoot: true,
      allPackages: false,
      packages: [],
    });
  });

  it('修改 .agents/ 技能目录只触发根级校验', () => {
    const res = computeAffected(
      ['.agents/skills/release/SKILL.md', '.agents/skills/real-device-test/scripts/setup-env.ts'],
      PACKAGES,
    );
    expect(res).toEqual({
      runRoot: true,
      allPackages: false,
      packages: [],
    });
  });
});

describe('resolvePackageDir', () => {
  it('按短目录名与完整包名解析目录，不存在时抛错', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'dsh-resolve-pkg-'));
    try {
      const pkgA = path.join(root, 'packages', 'alpha');
      mkdirSync(pkgA, { recursive: true });
      writeFileSync(path.join(pkgA, 'package.json'), JSON.stringify({ name: 'dsh-plugin-alpha' }));

      expect(resolvePackageDir(root, 'alpha')).toBe(pkgA);
      expect(resolvePackageDir(root, 'dsh-plugin-alpha')).toBe(pkgA);
      expect(() => resolvePackageDir(root, 'missing-pkg')).toThrow(/未找到目标包/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('changeset 解析与 GitHub Step Summary 渲染', () => {
  it('解析 frontmatter 中的多包与不同引号格式，忽略非法块', () => {
    const md = [
      '---',
      '"dsh-plugin-meta-tools": minor',
      "'dsh-plugin-lark-bridge': patch",
      '---',
      '',
      '新增工具能力。',
    ].join('\n');
    expect(parseChangesetFrontmatter(md)).toEqual([
      { name: 'dsh-plugin-meta-tools', type: 'minor' },
      { name: 'dsh-plugin-lark-bridge', type: 'patch' },
    ]);
    expect(parseChangesetFrontmatter('# No frontmatter\n')).toEqual([]);
  });

  it('readPendingChangesets 排除 README.md 并按文件名排序', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'dsh-changesets-'));
    try {
      const csDir = path.join(root, '.changeset');
      mkdirSync(csDir, { recursive: true });
      writeFileSync(path.join(csDir, 'README.md'), '# Changesets\n');
      writeFileSync(
        path.join(csDir, 'b-second.md'),
        '---\n"dsh-plugin-better-mcp": patch\n---\n\nFix b\n',
      );
      writeFileSync(
        path.join(csDir, 'a-first.md'),
        '---\n"dsh-plugin-meta-tools": minor\n---\n\nFeat a\n',
      );

      expect(readPendingChangesets(root)).toEqual([
        { file: 'a-first.md', releases: [{ name: 'dsh-plugin-meta-tools', type: 'minor' }] },
        { file: 'b-second.md', releases: [{ name: 'dsh-plugin-better-mcp', type: 'patch' }] },
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('formatGitHubSummary 渲染受影响包、空范围与待发布 changeset 信息', () => {
    const withPkgs = formatGitHubSummary(
      {
        runRoot: true,
        allPackages: false,
        packages: [
          { dir: 'lark-bridge', name: 'dsh-plugin-lark-bridge' },
          { dir: 'meta-tools', name: 'dsh-plugin-meta-tools' },
        ],
      },
      {
        event: 'pull_request',
        baseRef: 'origin/main',
        forceAll: false,
        pendingChangesets: [
          { file: 'add-meta.md', releases: [{ name: 'dsh-plugin-meta-tools', type: 'minor' }] },
        ],
      },
    );
    expect(withPkgs).toContain('pull_request');
    expect(withPkgs).toContain('origin/main');
    expect(withPkgs).toContain('dsh-plugin-meta-tools');
    expect(withPkgs).toContain('dsh-plugin-lark-bridge');
    expect(withPkgs).toContain('add-meta.md');

    const empty = formatGitHubSummary(
      { runRoot: false, allPackages: false, packages: [] },
      { event: 'push', baseRef: 'abc1234', pendingChangesets: [] },
    );
    expect(empty).toContain('无受影响包');
    expect(empty).toContain('无待发布 changeset');
  });
});
