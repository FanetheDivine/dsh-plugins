# Quickstart: 验证子包 AGENTS.md 与规则归属调整

## 前置条件

- Node.js >= 24.9、pnpm 11，已完成 `pnpm install`。
- 位于 worktree `worktrees/005-package-agents-md`（分支 `docs/005-package-agents-md`）。

## 验证步骤

1. 运行根级校验（含 `tests/package-agents-docs.test.ts`、全仓 Biome lint 与脚本/测试类型检查）：

   ```sh
   pnpm check:root
   ```

   预期：退出码 0，`tests/package-agents-docs.test.ts` 全部通过。

2. 运行 `practical-tool-bundle` 完整检查（因更新了 `src/better-search/index.ts` 顶注释）：

   ```sh
   pnpm --filter dsh-plugin-practical-tool-bundle full-check
   ```

   预期：退出码 0，源码测试、构建与 `package-pack.test.ts`（含 tarball 不含 `AGENTS.md`）全通。

3. 检索旧引用归零确认：

   ```sh
   git grep "原则 IX"
   ```

   预期：仅命中历史 `specs/005-package-agents-md/` 中的调研记录，业务代码、RDT、宪章与文档中命中数为 0。
