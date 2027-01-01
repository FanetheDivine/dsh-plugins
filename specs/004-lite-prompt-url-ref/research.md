# Research: Lite Prompt URL Rule in File References

## Repository Findings

- 简洁模式完整静态系统提示词定义在 `packages/practical-tool-bundle/src/codex-behavior/prompts.ts`。
- `buildFileReferencesSection(platform)` 按 `win32` 与 POSIX 分别返回 `WINDOWS_FILE_REFERENCES` 与 `POSIX_FILE_REFERENCES`，并作为 `buildLiteCompletePrompt` 的最后一段输出。
- 两段 `## File references` 当前均包含 4 条规则：
  - 文件或代码行引用必须写作 Markdown 链接 `[label](destination)`。
  - `[label]` 必须为短文件名或相对路径，引用行号时追加 `:10` 或 `:10-20`。
  - `(destination)` 必须为平台对应的绝对路径（Windows 盘符正斜杠且省略前导 `/` 与 `file://`；POSIX 以 `/` 开头且省略 `file://`），引用行号时追加 `#L10` 或 `#L10-L20`。
  - 平台专属正向示例。
- `WEB_TOOLS_RULE`（`packages/practical-tool-bundle/src/codex-behavior/prompts.ts`）在 `web` 开关开启时包含 `cite used URLs as Markdown links.`，关闭 `web` 开关时该条目被省略。
- 相关单元测试位于 `packages/practical-tool-bundle/tests/codex-behavior.test.ts`，其中校验 `buildFileReferencesSection` 在 `win32`/`linux`/`darwin` 下的平台差异、Markdown 链接格式隔离、段落结构与末尾位置。
- 技术文档归属为 `packages/practical-tool-bundle/docs/how-it-works.md`（简洁模式预设节），真机用例 E8 位于 `packages/practical-tool-bundle/rdt/browser-test.ts` 与 `packages/practical-tool-bundle/rdt/cases.md`。
- 本变更修改公开包 `packages/practical-tool-bundle` 的 `src/` 源码，按宪章原则 III 交付前需要添加 `.changeset/*.md`，并按宪章原则 II 同步更新单测（避免测试静态文案原文，改为断言行为与结构契约）。
- 仓库内无其他包通过 `workspace:*` 依赖 `dsh-plugin-practical-tool-bundle`。
