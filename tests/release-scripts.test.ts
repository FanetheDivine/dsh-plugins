// 发布与 changeset 脚本纯函数单测：覆盖非交互式 add-changeset、拓扑批量发布、协议残留校验、npm 版本校验、publish-guard 与 wait-npm-version。
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { resolveWaitTarget } from '../.agents/skills/release/scripts/wait-npm-version.ts';
import {
  buildChangesetPlan,
  formatChangesetMarkdown,
  parsePackageBumpSpec,
  sanitizeChangesetSlug,
} from '../scripts/add-changeset.ts';
import type { WorkspacePackage } from '../scripts/affected.ts';
import {
  assertResolvedTarballManifest,
  isSupportedNpmVersion,
  planPublishTargets,
  sortPublishOrder,
} from '../scripts/changeset-publish.ts';
import { isVersionPublished } from '../scripts/publish-guard.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const WORKSPACE_PACKAGES: readonly WorkspacePackage[] = [
  {
    dir: 'better-mcp',
    name: 'dsh-plugin-better-mcp',
    version: '0.1.14',
    private: false,
    workspaceDeps: [],
  },
  {
    dir: 'lark-bridge',
    name: 'dsh-plugin-lark-bridge',
    version: '0.4.32',
    private: false,
    workspaceDeps: ['dsh-plugin-meta-tools'],
  },
  {
    dir: 'meta-tools',
    name: 'dsh-plugin-meta-tools',
    version: '0.2.3',
    private: false,
    workspaceDeps: [],
  },
  {
    dir: 'template',
    name: 'dsh-plugin-template',
    version: '0.0.12',
    private: true,
    workspaceDeps: [],
  },
];

describe('add-changeset 纯逻辑', () => {
  it('支持按短目录名与完整包名解析升级声明，并拒绝私有包、未知包与非法级别', () => {
    expect(parsePackageBumpSpec('meta-tools:minor', WORKSPACE_PACKAGES)).toEqual({
      name: 'dsh-plugin-meta-tools',
      type: 'minor',
    });
    expect(parsePackageBumpSpec('dsh-plugin-lark-bridge:patch', WORKSPACE_PACKAGES)).toEqual({
      name: 'dsh-plugin-lark-bridge',
      type: 'patch',
    });

    expect(() => parsePackageBumpSpec('template:patch', WORKSPACE_PACKAGES)).toThrow(/私有包/);
    expect(() => parsePackageBumpSpec('unknown-pkg:patch', WORKSPACE_PACKAGES)).toThrow(/未找到/);
    expect(() => parsePackageBumpSpec('meta-tools:prerelease', WORKSPACE_PACKAGES)).toThrow(
      /非法升级级别/,
    );
    expect(() => parsePackageBumpSpec('meta-tools', WORKSPACE_PACKAGES)).toThrow(/格式/);
  });

  it('清洗 slug 并拒绝空 slug', () => {
    expect(sanitizeChangesetSlug('Fix Meta Tools! 2027')).toBe('fix-meta-tools-2027');
    expect(sanitizeChangesetSlug('---hello__world---')).toBe('hello-world');
    expect(() => sanitizeChangesetSlug('中文!!!')).toThrow(/slug/);
  });

  it('渲染按包名排序的标准 changeset Markdown，并拦截重复包或空说明', () => {
    const md = formatChangesetMarkdown(
      [
        { name: 'dsh-plugin-meta-tools', type: 'minor' },
        { name: 'dsh-plugin-better-mcp', type: 'patch' },
      ],
      '  修复工具参数校验并增强日志输出  ',
    );
    expect(md).toBe(
      [
        '---',
        '"dsh-plugin-better-mcp": patch',
        '"dsh-plugin-meta-tools": minor',
        '---',
        '',
        '修复工具参数校验并增强日志输出',
        '',
      ].join('\n'),
    );

    expect(() =>
      formatChangesetMarkdown(
        [
          { name: 'dsh-plugin-meta-tools', type: 'patch' },
          { name: 'dsh-plugin-meta-tools', type: 'minor' },
        ],
        'dup',
      ),
    ).toThrow(/重复/);
    expect(() =>
      formatChangesetMarkdown([{ name: 'dsh-plugin-meta-tools', type: 'patch' }], '   '),
    ).toThrow(/说明/);
  });

  it('buildChangesetPlan 生成指定名称的 changeset 写入计划', () => {
    const plan = buildChangesetPlan({
      specs: ['meta-tools:minor'],
      summary: '新增批量查询接口',
      workspacePackages: WORKSPACE_PACKAGES,
      name: 'Add Batch Query',
    });
    expect(plan.fileName).toBe('add-batch-query.md');
    expect(plan.content).toContain('"dsh-plugin-meta-tools": minor');
    expect(plan.content).toContain('新增批量查询接口');
  });
});

describe('changeset-publish 纯逻辑', () => {
  it('按 workspace 依赖拓扑排序，保证上游 meta-tools 先于下游 lark-bridge 且排除私有包', () => {
    const ordered = sortPublishOrder(WORKSPACE_PACKAGES);
    expect(ordered.map((p) => p.name)).toEqual([
      'dsh-plugin-better-mcp',
      'dsh-plugin-meta-tools',
      'dsh-plugin-lark-bridge',
    ]);
    expect(ordered.some((p) => p.name === 'dsh-plugin-template')).toBe(false);
  });

  it('检测循环依赖、缺失版本号与公开包依赖私有包并抛出明确错误', () => {
    const cyclic: WorkspacePackage[] = [
      { dir: 'a', name: 'pkg-a', version: '1.0.0', private: false, workspaceDeps: ['pkg-b'] },
      { dir: 'b', name: 'pkg-b', version: '1.0.0', private: false, workspaceDeps: ['pkg-a'] },
    ];
    expect(() => sortPublishOrder(cyclic)).toThrow(/循环依赖/);

    const missingVersion: WorkspacePackage[] = [
      { dir: 'a', name: 'pkg-a', private: false, workspaceDeps: [] },
    ];
    expect(() => sortPublishOrder(missingVersion)).toThrow(/version/);

    const dependsOnPrivate: WorkspacePackage[] = [
      { dir: 'priv', name: 'pkg-priv', version: '1.0.0', private: true, workspaceDeps: [] },
      {
        dir: 'pub',
        name: 'pkg-pub',
        version: '1.0.0',
        private: false,
        workspaceDeps: ['pkg-priv'],
      },
    ];
    expect(() => sortPublishOrder(dependsOnPrivate)).toThrow(/私有/);
  });

  it('校验 tarball manifest 无未解析的 workspace: 或 catalog: 协议', () => {
    expect(() =>
      assertResolvedTarballManifest(
        JSON.stringify({
          name: 'dsh-plugin-lark-bridge',
          version: '0.4.32',
          dependencies: { 'dsh-plugin-meta-tools': '0.2.3' },
        }),
      ),
    ).not.toThrow();

    expect(() =>
      assertResolvedTarballManifest(
        JSON.stringify({
          name: 'dsh-plugin-lark-bridge',
          dependencies: { 'dsh-plugin-meta-tools': 'workspace:*' },
        }),
      ),
    ).toThrow(/workspace:/);

    expect(() =>
      assertResolvedTarballManifest(
        JSON.stringify({
          name: 'dsh-plugin-better-mcp',
          devDependencies: { '@deepseek-ai/dsh-agent': 'catalog:' },
        }),
      ),
    ).toThrow(/catalog:/);

    expect(() => assertResolvedTarballManifest('not-json')).toThrow(/JSON/);
  });

  it('planPublishTargets 保持拓扑顺序并幂等跳过已上线版本', async () => {
    const ordered = sortPublishOrder(WORKSPACE_PACKAGES);
    const published = new Set(['dsh-plugin-better-mcp@0.1.14']);
    const plan = await planPublishTargets(ordered, async (name, version) =>
      published.has(`${name}@${version}`),
    );
    expect(plan.skipped.map((p) => p.name)).toEqual(['dsh-plugin-better-mcp']);
    expect(plan.toPublish.map((p) => p.name)).toEqual([
      'dsh-plugin-meta-tools',
      'dsh-plugin-lark-bridge',
    ]);
  });

  it('校验 npm 版本满足 OIDC Trusted Publishing 最低要求 (>= 11.5.1)', () => {
    expect(isSupportedNpmVersion('11.5.1')).toBe(true);
    expect(isSupportedNpmVersion('11.6.0')).toBe(true);
    expect(isSupportedNpmVersion('12.0.0')).toBe(true);
    expect(isSupportedNpmVersion('11.5.0')).toBe(false);
    expect(isSupportedNpmVersion('10.9.2')).toBe(false);
    expect(isSupportedNpmVersion('invalid')).toBe(false);
  });
});

describe('wait-npm-version resolveWaitTarget', () => {
  it('支持 --pkg 解析包名与版本、显式参数直通，且缺省 --pkg 时在无 version 的根仓给出明确 --pkg 提示', () => {
    const byPkg = resolveWaitTarget({ rootDir: REPO_ROOT, pkgSelector: 'meta-tools' });
    expect(byPkg.pkgName).toBe('dsh-plugin-meta-tools');
    expect(byPkg.targetVersion).toMatch(/^\d+\.\d+\.\d+/);

    expect(
      resolveWaitTarget({
        rootDir: REPO_ROOT,
        pkgName: 'custom-pkg',
        targetVersion: '9.9.9',
      }),
    ).toEqual({ pkgName: 'custom-pkg', targetVersion: '9.9.9' });

    expect(() => resolveWaitTarget({ rootDir: REPO_ROOT })).toThrow(/--pkg/);
  });
});

describe('publish-guard isVersionPublished', () => {
  it('命中版本返回 true，缺失版本或 404 返回 false，非 2xx 抛错并发送预期请求头', async () => {
    const calls: Array<{ url: string; accept?: string }> = [];
    const hit = await isVersionPublished('dsh-plugin-lark-bridge', '0.4.31', async (url, init) => {
      calls.push({
        url,
        ...(init?.headers?.accept === undefined ? {} : { accept: init.headers.accept }),
      });
      return {
        status: 200,
        ok: true,
        async json() {
          return { versions: { '0.4.31': {}, '0.4.30': {} } };
        },
      };
    });
    expect(hit).toBe(true);
    expect(calls[0]).toEqual({
      url: 'https://registry.npmjs.org/dsh-plugin-lark-bridge',
      accept: 'application/vnd.npm.install-v1+json',
    });

    const miss = await isVersionPublished('dsh-plugin-lark-bridge', '0.4.32', async () => ({
      status: 200,
      ok: true,
      async json() {
        return { versions: { '0.4.31': {} } };
      },
    }));
    expect(miss).toBe(false);

    const notFound = await isVersionPublished('@scope/pkg', '0.1.0', async (url) => {
      expect(url).toBe('https://registry.npmjs.org/%40scope%2Fpkg');
      return {
        status: 404,
        ok: false,
        async json() {
          return {};
        },
      };
    });
    expect(notFound).toBe(false);

    const noVersions = await isVersionPublished('dsh-plugin-lark-bridge', '0.1.0', async () => ({
      status: 200,
      ok: true,
      async json() {
        return {};
      },
    }));
    expect(noVersions).toBe(false);

    await expect(
      isVersionPublished('dsh-plugin-lark-bridge', '0.1.0', async () => ({
        status: 503,
        ok: false,
        async json() {
          return {};
        },
      })),
    ).rejects.toThrow(/HTTP 503/);
  });
});
