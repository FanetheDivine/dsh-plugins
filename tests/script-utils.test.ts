// 工作流编号与发布归档纯逻辑单元测试：覆盖 spec-number-lib 与 release-archive 的 planArchive（显式传参、零时钟依赖）。
import { describe, expect, it } from 'vitest';

import { escapeCmdExeArg } from '../.specify/scripts/proc-lib.ts';
import {
  featureNumberFromBranch,
  findMaxSpecNumber,
  findSpecNumberConflicts,
  parseRemoteBranches,
  sanitizeSlug,
  selectClaimOwner,
  specBranchesWithNumber,
} from '../.specify/scripts/spec-number-lib.ts';
import { planArchive } from '../scripts/release-archive.ts';

describe('Windows cmd.exe 参数安全校验（escapeCmdExeArg）', () => {
  it('为含空格、括号与批处理分隔符 , ; = 的参数加引号，并拒绝元字符与换行', () => {
    expect(escapeCmdExeArg('plain')).toBe('plain');
    expect(escapeCmdExeArg('')).toBe('""');
    expect(escapeCmdExeArg('status,conclusion,name,url')).toBe('"status,conclusion,name,url"');
    expect(escapeCmdExeArg('--loglevel=error')).toBe('"--loglevel=error"');
    expect(escapeCmdExeArg('a;b')).toBe('"a;b"');
    expect(escapeCmdExeArg('hello world')).toBe('"hello world"');
    expect(() => escapeCmdExeArg('a" & echo pwn')).toThrow(/disallowed/);
    expect(() => escapeCmdExeArg('%COMSPEC%')).toThrow(/disallowed/);
    expect(() => escapeCmdExeArg('a\nb')).toThrow(/disallowed/);
  });
});

describe('spec-number-lib 纯逻辑', () => {
  it('解析 3 位及以上编号前缀并忽略无编号分支', () => {
    expect(featureNumberFromBranch('feat/044-scripts-to-ts')).toBe('044');
    expect(featureNumberFromBranch('fix/1024-big-id')).toBe('1024');
    expect(featureNumberFromBranch('009-flat-name')).toBe('009');
    expect(featureNumberFromBranch('feat/99-too-short')).toBe('');
    expect(featureNumberFromBranch('main')).toBe('');
  });

  it('清洗短名称为 kebab-case slug 并在无有效字符时返回空串', () => {
    expect(sanitizeSlug('Scripts To TS!')).toBe('scripts-to-ts');
    expect(sanitizeSlug('---Hello__World 2---')).toBe('hello-world-2');
    expect(sanitizeSlug('中文!!!')).toBe('');
  });

  it('解析 git ls-remote --heads 输出并筛选同号分支', () => {
    const raw = [
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\trefs/heads/main',
      'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\trefs/heads/feat/044-alpha',
      'cccccccccccccccccccccccccccccccccccccccc\trefs/heads/fix/044-beta',
      '',
    ].join('\n');
    const branches = parseRemoteBranches(raw);
    expect(branches).toEqual(['main', 'feat/044-alpha', 'fix/044-beta']);
    expect(specBranchesWithNumber(branches, '044')).toEqual(['feat/044-alpha', 'fix/044-beta']);
    expect(specBranchesWithNumber(branches, '045')).toEqual([]);
  });

  it('按最大编号与 ASCII 字典序归属计算占号与冲突', () => {
    expect(
      findMaxSpecNumber(['specs/001-init', 'specs/043-poll', 'origin/feat/009-a', 'main']),
    ).toBe(43);
    expect(findMaxSpecNumber(['main', 'docs/readme'])).toBe(0);

    expect(selectClaimOwner(['fix/044-b', 'feat/044-a', 'chore/044-c'])).toBe('chore/044-c');
    expect(selectClaimOwner([])).toBe('');

    const conflicts = findSpecNumberConflicts(
      'refactor/044-scripts-to-ts',
      '044',
      ['refactor/044-scripts-to-ts', 'feat/044-other', 'feat/045-next'],
      ['specs/043-prev', 'specs/044-scripts-to-ts', 'specs/044-conflict'],
    );
    expect(conflicts).toEqual(['feat/044-other', 'specs/044-conflict']);
  });
});

describe('release-archive planArchive 纯逻辑', () => {
  it('存在条目时生成归档文件与重置后的 CHANGELOG.md，并剥离可选的 ## Unreleased 副标题', () => {
    const withUnreleased = '# Changelog\n\n## Unreleased\n\n- 新增脚本迁移\n- 升级 TS 7\n';
    const plan = planArchive(withUnreleased, '0.0.6', '2026-12-28');
    expect(plan.body).toBe('- 新增脚本迁移\n- 升级 TS 7');
    expect(plan.files).toEqual([
      {
        rel: 'changelogs/CHANGE.0.0.6.md',
        content: '# Changelog\n\n## [0.0.6] - 2026-12-28\n\n- 新增脚本迁移\n- 升级 TS 7\n',
      },
      {
        rel: 'CHANGELOG.md',
        content: '# Changelog\n',
      },
    ]);

    const directEntries = '# Changelog\n\n- 直接写在顶层下的条目\n';
    const directPlan = planArchive(directEntries, '0.0.6', '2026-12-28');
    expect(directPlan.body).toBe('- 直接写在顶层下的条目');
    expect(directPlan.files[0]?.content).toBe(
      '# Changelog\n\n## [0.0.6] - 2026-12-28\n\n- 直接写在顶层下的条目\n',
    );
  });

  it('模板原文与含 CRLF 空白时返回空计划；仅含空 ## Unreleased 或其他无条目文本时仅重置 CHANGELOG.md；无标题时把全文作正文', () => {
    expect(planArchive('# Changelog\n', '0.0.6', '2026-12-28')).toEqual({ body: '', files: [] });

    const crlfEmpty = planArchive('# Changelog\r\n\r\n   \r\n', '0.0.6', '2026-12-28');
    expect(crlfEmpty.body).toBe('');
    expect(crlfEmpty.files).toEqual([]);

    const headingOnlyDiff = planArchive('# Old Heading\n', '0.0.6', '2026-12-28');
    expect(headingOnlyDiff.body).toBe('');
    expect(headingOnlyDiff.files).toEqual([{ rel: 'CHANGELOG.md', content: '# Changelog\n' }]);

    const emptyInput = planArchive('', '0.0.6', '2026-12-28');
    expect(emptyInput.body).toBe('');
    expect(emptyInput.files).toEqual([{ rel: 'CHANGELOG.md', content: '# Changelog\n' }]);

    const noHeading = planArchive('- 条目 A\n- 条目 B\n', '0.0.6', '2026-12-28');
    expect(noHeading.body).toBe('- 条目 A\n- 条目 B');
    expect(noHeading.files).toHaveLength(2);

    const emptyUnreleased = planArchive(
      '# Changelog\r\n\r\n## Unreleased\r\n',
      '0.0.6',
      '2026-12-28',
    );
    expect(emptyUnreleased.body).toBe('');
    expect(emptyUnreleased.files).toEqual([{ rel: 'CHANGELOG.md', content: '# Changelog\n' }]);
  });
});
