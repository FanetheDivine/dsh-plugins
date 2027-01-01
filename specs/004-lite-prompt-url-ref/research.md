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

## Technical Decisions

### Decision 1: 共享单源 URL 规则常量并置于 `## File references` 段落末尾

- **Decision**: 在 `packages/practical-tool-bundle/src/codex-behavior/prompts.ts` 新增模块级常量 `URL_REFERENCE_RULE`，并在 `WINDOWS_FILE_REFERENCES` 与 `POSIX_FILE_REFERENCES` 末尾通过模板插值复用该条目。
- **Rationale**:
  - 保持 Windows 与 POSIX 两份段落的 URL 规则完全一致，避免后续漂移。
  - 置于本地文件路径 `Examples:` 之后作为独立条目，既保持前四条本地文件/行号规则的阅读连贯性，又不干扰既有跨平台路径示例的正则断言（`https://example.com` 不匹配盘符路径 `/\]\([A-Za-z]:\//` 或 POSIX 根路径 `/\]\(\//`）。
  - 使用 `, e.g. [Example](https://example.com).` 避免嵌套圆括号 `([Example](https://example.com))` 带来的可读性与解析干扰。
- **Alternatives considered**:
  - 直接在两个模板字符串中各手写一遍：易产生双份维护漂移，因此拒绝。
  - 拆出独立 `## URL references` 段落或修改 `## File references` 标题：超出用户“在 File Reference 一节加一条 url”的最小改动范围，因此拒绝。

### Decision 2: 单测校验结构与契约而非静态文案原文

- **Decision**: 在 `packages/practical-tool-bundle/tests/codex-behavior.test.ts` 扩展 `buildFileReferencesSection` 与 `buildLiteCompletePrompt` 测试，断言两平台均包含带完整 `https?://` 协议的 Markdown 链接示例与协议要求条目，且在 `subagent`/`web` 全部 4 种开关组合下稳定保留。
- **Rationale**: 严格符合宪章原则 II“禁止测试提示词原文，改为断言纯输入输出结构与行为契约”的约束，核心逻辑被误删或改坏时断言立即失败。
- **Alternatives considered**:
  - 使用精确整句 `toContain` 断言提示词原文：违反宪章原则 II，因此拒绝。

### Decision 3: 隔离真机测试必要性判定

- **Decision**: 本次变更仅调整纯静态系统提示词字符串内容，不涉及前端 UI、用户交互、DOM、宿主装载、`cordis.patch.yml`、工具注册或前后端 HTTP 通信，因此无需执行重型隔离真机测试，以 `pnpm --filter dsh-plugin-practical-tool-bundle full-check`（含 `typecheck`、`lint`、`test:code`、`build`、`test:dist`）完成全量验证。
- **Rationale**: 宿主装配逻辑与 `codex-behavior/index.ts` 生命周期均未变化，构建与打包契约通过 `test:dist`（含 `dist-freshness` 与 `package-pack`）直接验证。
- **Alternatives considered**:
  - 为纯静态提示词条目补充单独真机用例：收益低且耗时高，已有 E8 覆盖 `codex-behavior` 宿主装载与提示词注入，因此拒绝。
