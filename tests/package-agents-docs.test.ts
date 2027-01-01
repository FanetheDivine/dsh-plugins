// 子包 AGENTS.md 与规则归属单一事实源校验：验证总宪章原则 VIII、开发文档宿主搜索核对、全仓零旧原则 IX 残留与各包文档索引完整性。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 递归收集目录下指定扩展名的相对路径文件。 */
function collectFiles(baseDir: string, exts: readonly string[]): string[] {
  const out: string[] = [];
  if (!existsSync(baseDir)) return out;
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (exts.some((ext) => entry.name.endsWith(ext))) {
        out.push(path.relative(ROOT, full).replace(/\\/g, '/'));
      }
    }
  };
  walk(baseDir);
  return out;
}

describe('规则归属单一事实源（总宪章与开发文档）', () => {
  it('总宪章包含原则 VIII「工具变更性能与引用稳定」且不包含宿主 glob/grep 替换条款', () => {
    const constitution = readFileSync(path.join(ROOT, '.specify', 'constitution.md'), 'utf8');
    expect(constitution).toContain('### VIII. 工具变更性能与引用稳定');
    expect(constitution).toContain('事件合批');
    expect(constitution).toContain('自写入屏蔽');
    expect(constitution).toContain('引用稳定');
    expect(constitution).toContain('快照完整');
    expect(constitution).toContain('原始定义');
    expect(constitution).toContain('验证覆盖');
    expect(constitution).not.toContain('宿主 glob 与 grep 的替换');
  });

  it('根开发文档包含「宿主 glob 与 grep 的替换」升级核对步骤', () => {
    const devDoc = readFileSync(path.join(ROOT, 'docs', 'development.md'), 'utf8');
    expect(devDoc).toContain('宿主 glob 与 grep 的替换');
    expect(devDoc).toContain('@deepseek-ai/dsh-tool-fs-search');
    expect(devDoc).toContain('E11');
    expect(devDoc).toContain('E10');
  });

  it('全仓业务文档、源码、RDT 与宪章中不再残留旧「原则 IX」引用', () => {
    const targets = [
      '.specify/constitution.md',
      'AGENTS.md',
      ...collectFiles(path.join(ROOT, 'docs'), ['.md']),
      ...collectFiles(path.join(ROOT, 'packages'), ['.md', '.ts', '.tsx']),
    ];
    const staleHits: string[] = [];
    for (const rel of targets) {
      const text = readFileSync(path.join(ROOT, rel), 'utf8');
      if (text.includes('原则 IX')) staleHits.push(rel);
    }
    expect(staleHits).toEqual([]);
  });
});
