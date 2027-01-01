// 受影响包计算单测：覆盖单包变更、上游依赖反向传导、根配置全量触发、文档与 rdt 脚本变更。
import { describe, expect, it } from 'vitest';

import { computeAffected, type WorkspacePackage } from '../scripts/affected.ts';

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

  it('仅修改根级脚本、工作流或文档只跑根级校验', () => {
    const res = computeAffected(['.specify/constitution.md', 'docs/development.md'], PACKAGES);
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
