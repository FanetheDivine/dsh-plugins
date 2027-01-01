# Quickstart: 验证 `speckit-worktree-finish` Skill 精简结果

## 前置条件

- 当前工作目录位于特性 worktree：`worktrees/002-simplify-worktree-finish`
- Node.js >= 24.9 与 pnpm 11 已安装

## 验证步骤

1. 核对行数与结构：

   ```sh
   node -e "const fs = require('node:fs'); const lines = fs.readFileSync('.agents/skills/speckit-worktree-finish/SKILL.md', 'utf8').trimEnd().split(/\r?\n/); console.log('lines:', lines.length);"
   ```

   预期输出：`lines:` 数值小于等于 `65`。

2. 核对脚本、令牌与关键约束完整保留：

   - 6 个脚本均以 `node .specify/scripts/<name>.ts` 形式存在：`sync-baseline.ts`、`check-spec-number.ts`、`wait-pr-checks.ts`、`wait-pr-merge.ts`、`sync-main.ts`、`finish-worktree.ts`。
   - 全部 10 类轮询令牌与错误前缀均在共享表中覆盖：`MERGED`、`FAILED`、`CHECKS_FAILED`、`CONFLICTING`、`BEHIND`、`FEEDBACK`、`DRAFT`、`BASE_MISMATCH`、`BLOCKED`、`CLOSED`、`ERROR:`。
   - 不包含未使用的 `FEATURE_DIR` 与本机绝对路径。
   - 保留 3 条安全禁令：主工作区拦截、禁止自行合并 PR、禁止强制移除被拒 worktree。

3. 运行受影响范围与根级质量门禁：

   ```sh
   pnpm affected -- --base origin/main
   pnpm check:root
   ```

   预期结果：`pnpm affected` 输出 `runRoot: true` 与 `packages: []`；`pnpm check:root` 退出码为 `0`。
