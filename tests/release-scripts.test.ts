// 发布与归档脚本纯函数单测：覆盖 tag 格式解析、CHANGELOG 归档计划与 publish-guard 查询。
import { describe, expect, it } from 'vitest';

import { isVersionPublished } from '../scripts/publish-guard.ts';
import { planArchive } from '../scripts/release-archive.ts';
import { formatReleaseTag, parseReleaseTag } from '../scripts/release-package.ts';

describe('release-package tag 工具', () => {
  it('构造与解析 <pkg-name>@<version> tag', () => {
    const tag = formatReleaseTag('dsh-plugin-lark-bridge', '0.4.33');
    expect(tag).toBe('dsh-plugin-lark-bridge@0.4.33');
    expect(parseReleaseTag(tag)).toEqual({
      name: 'dsh-plugin-lark-bridge',
      version: '0.4.33',
    });
    expect(parseReleaseTag('dsh-plugin-meta-tools@0.2.4-rc.1')).toEqual({
      name: 'dsh-plugin-meta-tools',
      version: '0.2.4-rc.1',
    });
    expect(parseReleaseTag('v0.4.33')).toBeNull();
    expect(parseReleaseTag('@0.4.33')).toBeNull();
  });
});

describe('release-archive planArchive', () => {
  it('有条目时生成归档文件并重置 CHANGELOG.md', () => {
    const plan = planArchive(
      '# Changelog\n\n## Unreleased\n\n- feat: add x\n',
      '1.2.3',
      '2027-01-01',
    );
    expect(plan.body).toContain('feat: add x');
    expect(plan.files.map((f) => f.rel)).toEqual(['changelogs/CHANGE.1.2.3.md', 'CHANGELOG.md']);
  });

  it('空模板不产生文件写入', () => {
    expect(planArchive('# Changelog\n', '1.2.3', '2027-01-01').files).toEqual([]);
  });
});

describe('publish-guard isVersionPublished', () => {
  it('404 视为未发布，200 按 versions 字段判定', async () => {
    const notFound = await isVersionPublished('dsh-plugin-demo', '0.1.0', async () => ({
      status: 404,
      ok: false,
      json: async () => ({}),
    }));
    expect(notFound).toBe(false);

    const exists = await isVersionPublished('dsh-plugin-demo', '0.1.0', async () => ({
      status: 200,
      ok: true,
      json: async () => ({ versions: { '0.1.0': {} } }),
    }));
    expect(exists).toBe(true);
  });
});
