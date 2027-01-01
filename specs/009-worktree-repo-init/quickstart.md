# Quickstart: Worktree 仓库初始化指引与命令约定

## Prerequisites

- 位于特性 worktree 根目录（`worktrees/009-worktree-repo-init`），当前分支为 `chore/009-worktree-repo-init`。
- 已在当前 worktree 执行 `pnpm i` 完成仓库初始化。

## Verification Steps

1. 核对 `AGENTS.md` 的 `## 常用命令` 节包含 `- 仓库初始化：\`pnpm i\``，且未引入指向 `.agents/skills/` 的链接。
2. 核对 `.agents/skills/speckit-worktree-create/SKILL.md` 包含在切换到 `WORKTREE_PATH` 之后、运行 `/speckit-specify` 之前的「初始化仓库」步骤，且：
   - 指示遵循项目约定的初始化方式（如 `AGENTS.md`），不硬编码包管理器命令。
   - 明确说明复用已有已初始化 worktree 时跳过，以及初始化失败时报错停止。
3. 运行格式、受影响范围与根级检查：

```sh
pnpm format
pnpm affected -- --base origin/main
pnpm check:root
```

## Expected Outcomes

- `pnpm format` 无未格式化残留。
- `pnpm affected -- --base origin/main` 识别出根级校验（`runRoot: true`）且无受影响插件包。
- `pnpm check:root` 全部通过，包含 `tests/package-agents-docs.test.ts` 的链接完整性、L0 单向层级与零本机绝对路径校验。
