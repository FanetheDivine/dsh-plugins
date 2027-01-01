# Quickstart: 006 统一文档、宪章与 Skills 验证指南

## 前置条件

- 位于分支 `docs/006-unify-docs-speckit` 的 worktree 目录。
- Node.js >= 24.9.0 与 pnpm 11，已执行 `pnpm install`。

## 验证步骤

1. **运行根级守护单测与脚本类型检查**：
   ```sh
   pnpm check:root
   ```
   预期结果：退出码为 0；`tests/package-agents-docs.test.ts`、`tests/release-scripts.test.ts`、`tests/script-utils.test.ts` 及全仓 Biome lint 全部通过，且 `tsconfig.scripts.json` 完成全部脚本与 `packages/*/{tsdown,vitest}.config.ts` 类型检查。

2. **核验全仓构建、单测与打包边界**：
   ```sh
   pnpm full-check
   ```
   预期结果：退出码为 0；全部 6 个插件包的 `typecheck`、`lint`、`test:code`、`build` 与 `test:dist` 全部通过（且各包 `AGENTS.md`、`docs/`、`rdt/` 不进入发布的 tarball）。

3. **抽检关键 CLI 脚本帮助与错误引导**：
   ```sh
   node scripts/release-archive.ts --help
   node .agents/skills/release/scripts/wait-npm-version.ts --help
   ```
   预期结果：退出码为 0，单行克制用法说明准确。

4. **双批次 Subagent 全量复检（每批最多 2 个）**：
   - 批次 1：对照六个源仓库复检内容与流程零遗漏、公共内容零残留重复。
   - 批次 2：全仓复检单向文档层级（0 死链、0 反向引用、0 循环引用）、静态事实零历史对比与宪章零重复、Spec Kit 与 skills 端到端一致性。
