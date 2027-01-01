# Quickstart: Lite Prompt URL Rule in File References

## Prerequisites

- Node.js >= 24.9.0 与 pnpm 已就绪
- 当前工作目录位于 feature worktree 根目录，已完成 `pnpm install`

## Verification Steps

1. 运行 `codex-behavior` 单元测试，确认 Windows / Linux / macOS 平台的 `buildFileReferencesSection` 与 `buildLiteCompletePrompt` 契约全部通过：

   ```sh
   pnpm --filter dsh-plugin-practical-tool-bundle exec vitest run tests/codex-behavior.test.ts
   ```

2. 运行受影响包完整质量门禁（包含 `typecheck`、`lint`、`test:code`、`build` 与 `test:dist`）：

   ```sh
   pnpm --filter dsh-plugin-practical-tool-bundle full-check
   ```

3. 核对受影响包计算与 changeset 状态：

   ```sh
   pnpm affected -- --base origin/main
   pnpm changeset status
   ```

## Expected Outcomes

- `tests/codex-behavior.test.ts` 全部通过，`win32`、`linux`、`darwin` 输出的 `## File references` 段落均包含带完整 `http://` / `https://` 协议的 Markdown URL 链接规范，且保留跨平台本地文件路径隔离。
- `dsh-plugin-practical-tool-bundle` 的 `full-check` 退出码为 `0`。
- `pnpm changeset status` 列出 `dsh-plugin-practical-tool-bundle` 的 `patch` 变更条目。
