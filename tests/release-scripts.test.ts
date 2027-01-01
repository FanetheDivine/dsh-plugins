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
