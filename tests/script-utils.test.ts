// 工作流编号与参数转义纯逻辑单元测试：覆盖 proc-lib 与 spec-number-lib（显式传参、零时钟依赖）。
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
