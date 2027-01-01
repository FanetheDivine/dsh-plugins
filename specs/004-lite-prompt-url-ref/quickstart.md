# Quickstart: Lite Prompt Resource References Section

## Prerequisites

- Node.js >= 24.9.0 与 pnpm 已就绪
- 当前工作目录位于 feature worktree 根目录，已完成 `pnpm install`

## Verification Steps

1. 运行 `codex-behavior` 单元测试，确认 Windows / Linux / macOS 平台的 `buildFileReferencesSection` 与 `buildLiteCompletePrompt` 标题及三段式结构契约全部通过：

   ```sh
   pnpm --filter dsh-plugin-practical-tool-bundle exec vitest run tests/codex-behavior.test.ts
   ```

2. 运行受影响包完整质量门禁与根级检查：

   ```sh
   pnpm --filter dsh-plugin-practical-tool-bundle full-check
   pnpm check:root
   ```

3. 核对受影响包计算与 changeset 状态：

   ```sh
   pnpm affected -- --base origin/main
   pnpm changeset status
   ```

## Expected Outcomes

- `tests/codex-behavior.test.ts` 全部通过，`win32`、`linux`、`darwin` 输出均以 `## Resource references` 开头且包含 3 条顶层规则（资源引用总纲、平台本地文件规则、完整协议 URL 规则），保留跨平台本地文件路径隔离。
- `dsh-plugin-practical-tool-bundle` 的 `full-check` 与根级 `check:root` 退出码均为 `0`。
- `pnpm changeset status` 列出 `dsh-plugin-practical-tool-bundle` 的 `patch` 变更条目。
