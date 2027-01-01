// 全仓文档单向层级、链接完整性与单一事实源校验：守护 L0/L1a/L1b/L2 严格 DAG、宪章零重复、6 包索引与零残留。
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
  return out.sort();
}

/** 剥离围栏代码块与行内代码片段，避免把示例中的语法误识别为 Markdown 链接或标题。 */
function stripCode(markdown: string): string {
  return markdown.replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]+`/g, '');
}

/** 按 GitHub / GFM 规则从标题文本推导锚点 slug。 */
function headingToSlug(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-');
}

/** 提取文档中全部标题对应的锚点集合。 */
function extractHeadingSlugs(markdown: string): Set<string> {
  const slugs = new Set<string>();
  const counts = new Map<string, number>();
  const cleaned = markdown.replace(/^```[\s\S]*?^```/gm, '');
  for (const match of cleaned.matchAll(/^#{1,6}\s+(.+)$/gm)) {
    const base = headingToSlug(match[1] ?? '');
    if (!base) continue;
    const prev = counts.get(base) ?? 0;
    counts.set(base, prev + 1);
    slugs.add(prev === 0 ? base : `${base}-${prev}`);
  }
  return slugs;
}

interface ParsedLink {
  readonly raw: string;
  readonly targetPath: string;
  readonly anchor: string;
}

/** 提取 Markdown 中的相对链接（排除 http(s) 与 mailto）。 */
function extractRelativeLinks(markdown: string): ParsedLink[] {
  const links: ParsedLink[] = [];
  const cleaned = stripCode(markdown);
  const regex = /!?\[[^\]]*\]\(([^)]+)\)/g;
  for (const match of cleaned.matchAll(regex)) {
    const raw = (match[1] ?? '').trim();
    if (!raw || /^(https?:|mailto:)/i.test(raw)) continue;
    const hashIdx = raw.indexOf('#');
    const targetPath = hashIdx === -1 ? raw : raw.slice(0, hashIdx);
    const anchor = hashIdx === -1 ? '' : decodeURIComponent(raw.slice(hashIdx + 1));
    links.push({ raw, targetPath, anchor });
  }
  return links;
}

/** 校验单个 Markdown 文件内所有相对链接目标与锚点均有效，返回解析后的仓库相对目标集合。 */
function assertLinksValid(relFile: string): Set<string> {
  const absFile = path.join(ROOT, relFile);
  const content = readFileSync(absFile, 'utf8');
  const resolvedTargets = new Set<string>();
  for (const link of extractRelativeLinks(content)) {
    const absTarget = link.targetPath
      ? path.resolve(path.dirname(absFile), link.targetPath)
      : absFile;
    expect(existsSync(absTarget), `${relFile} 存在断链: ${link.raw}`).toBe(true);
    const relTarget = path.relative(ROOT, absTarget).replace(/\\/g, '/');
    resolvedTargets.add(relTarget);
    if (link.anchor && relTarget.endsWith('.md')) {
      const targetContent = readFileSync(absTarget, 'utf8');
      const slugs = extractHeadingSlugs(targetContent);
      expect(
        slugs.has(link.anchor),
        `${relFile} 锚点不存在: ${link.raw}（目标 ${relTarget} 可用锚点: ${[...slugs].join(', ')}）`,
      ).toBe(true);
    }
  }
  return resolvedTargets;
}

describe('规则归属单一事实源（总宪章与包专属升级核对）', () => {
  it('总宪章自包含原则 I–VIII，不含 ../docs/ 链接、单包内部路径或宿主搜索替换条款', () => {
    const constitution = readFileSync(path.join(ROOT, '.specify', 'constitution.md'), 'utf8');
    expect(constitution).toContain('### VIII. 工具变更性能与引用稳定');
    expect(constitution).toContain('事件合批');
    expect(constitution).toContain('自写入屏蔽');
    expect(constitution).toContain('引用稳定');
    expect(constitution).toContain('快照完整');
    expect(constitution).toContain('原始定义');
    expect(constitution).toContain('验证覆盖');
    expect(constitution).not.toContain('宿主 glob 与 grep 的替换');
    expect(constitution).not.toContain('src/tool-change-coordinator.ts');
    expect(constitution).not.toContain('../docs/');
    expect(extractRelativeLinks(constitution)).toEqual([]);
  });

  it('practical-tool-bundle/docs/known-risks.md 包含宿主 glob 与 grep 升级核对步骤', () => {
    const risksDoc = readFileSync(
      path.join(ROOT, 'packages', 'practical-tool-bundle', 'docs', 'known-risks.md'),
      'utf8',
    );
    expect(risksDoc).toContain('宿主 glob 与 grep 核对');
    expect(risksDoc).toContain('@deepseek-ai/dsh-tool-fs-search');
    expect(risksDoc).toContain('E10');
    expect(risksDoc).toContain('E11');
  });

  it('全仓业务文档、源码、RDT 与宪章中不残留旧「原则 IX」引用', () => {
    const targets = [
      '.specify/constitution.md',
      'AGENTS.md',
      ...collectFiles(path.join(ROOT, 'docs'), ['.md']),
      ...collectFiles(path.join(ROOT, 'packages'), ['.md', '.ts', '.tsx']),
    ];
    const staleHits = targets.filter((rel) =>
      readFileSync(path.join(ROOT, rel), 'utf8').includes('原则 IX'),
    );
    expect(staleHits).toEqual([]);
  });
});

describe('严格单向静态文档层级（L0 → L1a / L1b → L2）与 100% 索引覆盖', () => {
  const packagesDir = path.join(ROOT, 'packages');
  const pkgDirs = readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  it('L0 根 AGENTS.md 索引 README.md、全部根 docs/*.md 与全部 6 个子包 AGENTS.md，且无断链', () => {
    const targets = assertLinksValid('AGENTS.md');
    expect(targets.has('README.md')).toBe(true);

    const rootDocs = collectFiles(path.join(ROOT, 'docs'), ['.md']);
    expect(rootDocs.length).toBeGreaterThanOrEqual(7);
    for (const doc of rootDocs) {
      expect(targets.has(doc), `根 AGENTS.md 遗漏索引: ${doc}`).toBe(true);
    }

    expect(pkgDirs).toEqual([
      'better-mcp',
      'lark-bridge',
      'meta-tools',
      'practical-tool-bundle',
      'skill-folder',
      'template',
    ]);
    for (const dir of pkgDirs) {
      const pkgAgents = `packages/${dir}/AGENTS.md`;
      expect(targets.has(pkgAgents), `根 AGENTS.md 遗漏子包入口: ${pkgAgents}`).toBe(true);
    }
  });

  it('L1a 根 docs/*.md 零断链且严格仅平级引用 docs/*.md（禁止反向指向 AGENTS.md、.specify 或 .agents）', () => {
    const rootDocs = collectFiles(path.join(ROOT, 'docs'), ['.md']);
    for (const doc of rootDocs) {
      const targets = assertLinksValid(doc);
      for (const target of targets) {
        expect(
          target.startsWith('docs/'),
          `${doc} 存在跨层或反向链接: ${target}（L1a 仅允许平级引用 docs/*.md）`,
        ).toBe(true);
      }
    }
  });

  it('L1b 各子包 AGENTS.md 覆盖全部 6 包，100% 索引包内文档与 rdt/cases.md，且禁止越界/反向链接', () => {
    const forbiddenHeadings = [
      '# 主工作区',
      '# 开发流程',
      '# 写作规范',
      '## 工具变更性能与引用稳定',
      '## 宿主 glob 与 grep 的替换',
    ];

    for (const dir of pkgDirs) {
      const relAgents = `packages/${dir}/AGENTS.md`;
      const absAgents = path.join(ROOT, relAgents);
      expect(existsSync(absAgents), `缺少 ${relAgents}`).toBe(true);
      expect(
        existsSync(path.join(ROOT, 'packages', dir, 'rdt', 'cases.md')),
        `缺少 packages/${dir}/rdt/cases.md`,
      ).toBe(true);

      const content = readFileSync(absAgents, 'utf8');
      for (const heading of forbiddenHeadings) {
        expect(content, `${relAgents} 不应重复 ${heading}`).not.toContain(heading);
      }

      const targets = assertLinksValid(relAgents);
      for (const target of targets) {
        expect(
          target.startsWith(`packages/${dir}/`) && target !== relAgents,
          `${relAgents} 存在越界或反向链接: ${target}`,
        ).toBe(true);
      }

      const expectedDocs = [
        `packages/${dir}/README.md`,
        ...collectFiles(path.join(packagesDir, dir, 'docs'), ['.md']),
        ...collectFiles(path.join(packagesDir, dir, 'rdt'), ['.md']),
      ];
      for (const docRel of expectedDocs) {
        expect(targets.has(docRel), `${relAgents} 遗漏包内文档索引: ${docRel}`).toBe(true);
      }
    }
  });

  it('L2 子包 docs/*.md、rdt/*.md 与 README.md 零断链且严格仅包内平级引用（禁止反向指向 AGENTS.md 或根目录）', () => {
    for (const dir of pkgDirs) {
      const l2Files = [
        `packages/${dir}/README.md`,
        ...collectFiles(path.join(packagesDir, dir, 'docs'), ['.md']),
        ...collectFiles(path.join(packagesDir, dir, 'rdt'), ['.md']),
      ];
      for (const rel of l2Files) {
        const targets = assertLinksValid(rel);
        for (const target of targets) {
          expect(
            target.startsWith(`packages/${dir}/`) && target !== `packages/${dir}/AGENTS.md`,
            `${rel} 存在反向或越界链接: ${target}`,
          ).toBe(true);
        }
      }
    }
  });

  it('特殊契约子包在 AGENTS.md 中明确声明关键约束', () => {
    const meta = readFileSync(path.join(packagesDir, 'meta-tools', 'AGENTS.md'), 'utf8');
    expect(meta).toContain('.d.ts');
    expect(meta).toContain('session_switch_model');

    const lark = readFileSync(path.join(packagesDir, 'lark-bridge', 'AGENTS.md'), 'utf8');
    expect(lark).toContain('workspace:*');
    expect(lark).toContain('dsh-plugin-meta-tools');

    const tmpl = readFileSync(path.join(packagesDir, 'template', 'AGENTS.md'), 'utf8');
    expect(tmpl).toContain('private: true');
    expect(tmpl).toContain('demo_echo');

    const ptb = readFileSync(path.join(packagesDir, 'practical-tool-bundle', 'AGENTS.md'), 'utf8');
    expect(ptb).toContain('tool-change-coordinator');
    expect(ptb).toContain('known-risks.md');
  });
});

describe('全仓静态文档与技能链接卫生（零旧仓 URL、零过期版本号、零本机绝对路径）', () => {
  const staticDocs = [
    'README.md',
    'AGENTS.md',
    '.specify/constitution.md',
    ...collectFiles(path.join(ROOT, 'docs'), ['.md']),
    ...collectFiles(path.join(ROOT, 'packages'), ['.md']).filter(
      (rel) => !rel.includes('/changelogs/') && !rel.endsWith('/CHANGELOG.md'),
    ),
  ];

  const skillDocs = collectFiles(path.join(ROOT, '.agents', 'skills'), ['.md']);

  it('全部 skill Markdown 文档无断链', () => {
    for (const rel of skillDocs) {
      assertLinksValid(rel);
    }
  });

  it('静态文档与宪章不含旧独立仓库 URL、过期硬编码版本号或本机绝对路径', () => {
    const legacyRepoHits: string[] = [];
    const staleVersionHits: string[] = [];
    const localPathHits: string[] = [];

    for (const rel of [...staticDocs, ...skillDocs]) {
      const content = readFileSync(path.join(ROOT, rel), 'utf8');
      if (content.includes('FanetheDivine/dsh-plugin-')) legacyRepoHits.push(rel);
      if (/\b(?:0\.4\.0-rc\.1|0\.2\.2-rc\.5|meta-tools 0\.2\.3)\b/.test(content)) {
        staleVersionHits.push(rel);
      }
      if (/[Dd]:\\|C:\\Users\\|\/Users\/[A-Za-z0-9._-]+\//.test(content)) {
        localPathHits.push(rel);
      }
    }

    expect(legacyRepoHits, '存在旧独立仓库 URL').toEqual([]);
    expect(staleVersionHits, '存在过期硬编码版本号').toEqual([]);
    expect(localPathHits, '存在本机绝对路径').toEqual([]);
  });
});
