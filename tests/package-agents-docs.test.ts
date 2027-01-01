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

/** 提取 Markdown 中的相对文件链接（排除 http(s) 与纯锚点）。 */
function extractRelativeLinks(markdown: string): string[] {
  const links: string[] = [];
  const regex = /\[[^\]]*\]\(([^)]+)\)/g;
  for (const match of markdown.matchAll(regex)) {
    const raw = (match[1] ?? '').trim();
    if (!raw || /^https?:\/\//i.test(raw) || raw.startsWith('#')) continue;
    const withoutHash = raw.split('#')[0] ?? '';
    if (withoutHash) links.push(withoutHash);
  }
  return links;
}

describe('全仓子包精简版 AGENTS.md 覆盖与链接完整性', () => {
  const packagesDir = path.join(ROOT, 'packages');
  const pkgDirs = readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  it('全部 6 个插件子包均包含 AGENTS.md 且不含重复根级通用章节或本机路径', () => {
    expect(pkgDirs).toEqual([
      'better-mcp',
      'lark-bridge',
      'meta-tools',
      'practical-tool-bundle',
      'skill-folder',
      'template',
    ]);

    const forbiddenHeadings = [
      '# 主工作区',
      '# 开发流程',
      '# 写作规范',
      '## 工具变更性能与引用稳定',
      '## 宿主 glob 与 grep 的替换',
    ];

    for (const dir of pkgDirs) {
      const agentsPath = path.join(packagesDir, dir, 'AGENTS.md');
      expect(existsSync(agentsPath), `缺少 packages/${dir}/AGENTS.md`).toBe(true);
      const content = readFileSync(agentsPath, 'utf8');
      expect(content, `${dir} 不应重复引用根 AGENTS.md`).not.toContain('../../AGENTS.md');
      for (const heading of forbiddenHeadings) {
        expect(content, `${dir} 不应重复 ${heading}`).not.toContain(heading);
      }
      expect(content, `${dir} 不得含 Windows 盘符路径`).not.toMatch(/[A-Za-z]:\\/);
    }
  });

  it('各子包 AGENTS.md 索引全部包内现有 Markdown 文档且所有相对链接目标均存在', () => {
    for (const dir of pkgDirs) {
      const pkgRoot = path.join(packagesDir, dir);
      const agentsPath = path.join(pkgRoot, 'AGENTS.md');
      const content = readFileSync(agentsPath, 'utf8');
      const links = extractRelativeLinks(content);

      const resolvedTargets = new Set<string>();
      for (const link of links) {
        const target = path.resolve(pkgRoot, link);
        expect(existsSync(target), `packages/${dir}/AGENTS.md 死链: ${link}`).toBe(true);
        resolvedTargets.add(path.relative(pkgRoot, target).replace(/\\/g, '/'));
      }

      const expectedDocs = [
        'README.md',
        ...collectFiles(path.join(pkgRoot, 'docs'), ['.md']).map((rel) =>
          rel.replace(`packages/${dir}/`, ''),
        ),
        ...collectFiles(path.join(pkgRoot, 'rdt'), ['.md']).map((rel) =>
          rel.replace(`packages/${dir}/`, ''),
        ),
      ];
      for (const docRel of expectedDocs) {
        expect(
          resolvedTargets.has(docRel),
          `packages/${dir}/AGENTS.md 遗漏包内文档索引: ${docRel}`,
        ).toBe(true);
      }
    }
  });

  it('特殊契约子包在 AGENTS.md 中明确声明关键约束', () => {
    const meta = readFileSync(path.join(packagesDir, 'meta-tools', 'AGENTS.md'), 'utf8');
    expect(meta).toContain('.d.ts');

    const lark = readFileSync(path.join(packagesDir, 'lark-bridge', 'AGENTS.md'), 'utf8');
    expect(lark).toContain('workspace:*');
    expect(lark).toContain('dsh-plugin-meta-tools');

    const tmpl = readFileSync(path.join(packagesDir, 'template', 'AGENTS.md'), 'utf8');
    expect(tmpl).toContain('private');
    expect(tmpl).toContain('../../docs/template-conversion.md');
  });
});
