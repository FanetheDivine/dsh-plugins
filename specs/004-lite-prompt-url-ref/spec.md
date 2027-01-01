# Feature Specification: Lite Prompt URL Rule in File References

**Feature Branch**: `feat/004-lite-prompt-url-ref`

**Created**: 2027-01-02

**Status**: Draft

**Affected Packages**: `packages/practical-tool-bundle`

**Input**: User description: "简洁模式的系统提示词 里 File Rerfence一节描述文件引用的规范。加一条url"

## Clarifications

### Session 2027-01-02

- Q: 在简洁模式系统提示词的 `## File references` 段落中新增的 URL 规则具体指哪一类规范？ → A: 选项 A：外部网页 URL 引用规范，规定回复中的 HTTP/HTTPS URL 必须写成含完整协议（`http://` 或 `https://`）的 Markdown 链接（如 `[label](https://example.com)`），且独立于 `web` 开关生效。

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 简洁模式系统提示词规范外部 URL 的 Markdown 链接格式 (Priority: P1)

在简洁模式会话中，系统提示词末尾的 `## File references` 段落除规定本地文件与代码行的 Markdown 链接格式外，新增一条外部 HTTP/HTTPS URL 引用规范，要求模型在回复中引用网页或外部 URL 时必须写成含完整协议（`http://` 或 `https://`）的 Markdown 链接并附示例，使链接在桌面端与网页端均可直接点击。

**Why this priority**: 该段落直接约束简洁模式下模型输出的链接格式，确保外部 URL 在所有平台及开关配置下均以可点击的完整 Markdown 链接呈现。

**Independent Test**: 通过 `[Unit: Function I/O]` 调用 `buildFileReferencesSection` 与 `buildLiteCompletePrompt`，分别校验 `win32`、`linux`、`darwin` 平台及 `subagent`/`web` 四种开关组合的输出。

**Acceptance Scenarios**:

1. **Given** 运行平台为 `win32`，**When** 构建简洁模式完整静态系统提示词，**Then** 末尾 `## File references` 段落包含新增的外部 HTTP/HTTPS URL Markdown 链接规范及完整协议示例，同时保留原有 Windows 盘符正斜杠文件路径规范与正向示例。
2. **Given** 运行平台为 `linux` 或 `darwin`，**When** 构建简洁模式完整静态系统提示词，**Then** 末尾 `## File references` 段落包含新增的外部 HTTP/HTTPS URL Markdown 链接规范及完整协议示例，同时保留原有 POSIX 绝对路径文件规范与正向示例。
3. **Given** `web` 开关为关闭（`web: false`）或开启（`web: true`），**When** 构建简洁模式完整静态系统提示词，**Then** 末尾 `## File references` 段落始终包含该外部 URL 引用规范，且不依赖 `web_search` 或 `web_fetch` 工具指引。

---

### Edge Cases

- 在 `win32` 与 POSIX（`linux` / `darwin`）平台下，新增 URL 规则与示例不得破坏既有跨平台本地路径示例隔离（Windows 段落不出现 POSIX 根路径文件链接示例，POSIX 段落不出现 Windows 盘符文件链接示例）。
- 当 `web` 开关关闭时，新增 URL 规则中不得提及已隐藏的 `web_search` / `web_fetch` 工具名。
- 系统提示词段保持 `complete: true`、`interpolate: false`，不得引入模板占位符 `{{`、多余连续空行（`\n\n\n`）或尾随换行。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST 在简洁模式系统提示词 `buildFileReferencesSection` 输出的 `## File references` 段落中新增一条外部 URL 引用规则，明确要求回复中的 HTTP/HTTPS URL 必须写成包含完整协议（`http://` 或 `https://`）的 Markdown 链接 `[label](url)` 并给出正向示例（如 `[Example](https://example.com)`）。
- **FR-002**: System MUST 在 Windows（`win32`）与 POSIX（`linux`、`darwin`）两个平台的 `## File references` 段落中同时包含该外部 URL 规则，且保持原有本地文件与代码行引用规则及平台专属路径示例不变。
- **FR-003**: System MUST 使该外部 URL 规则独立于 `subagent` 与 `web` 开关生效，不提及非简洁模式自带工具名或具体 shell 工具名。
- **FR-004**: System MUST 同步更新 `packages/practical-tool-bundle/tests/codex-behavior.test.ts` 的结构与契约断言、`packages/practical-tool-bundle/docs/how-it-works.md` 的简洁模式系统提示词说明，并按发布规范添加 `.changeset/*.md`。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `buildFileReferencesSection` 与 `buildLiteCompletePrompt` 在 `win32`、`linux`、`darwin` 平台及 4 种 `subagent`/`web` 开关组合下均输出符合规范的外部 URL 规则，且 `packages/practical-tool-bundle` 的 `full-check`（`typecheck`、`lint`、`test:code`、`build`、`test:dist`）全部通过。
- **SC-002**: 新增规则保持英文、简洁肯定句与 `MUST` 强约束风格，与 `## File references` 原有条目一致，且未破坏跨平台本地文件路径示例隔离与 `## Using your tools` 开关裁剪行为。

## Assumptions

- 段落标题保持 `## File references` 不变，仅在段内新增一条外部 URL 引用规则（不拆分或重命名标题）。
- `WEB_TOOLS_RULE` 中的 `cite used URLs as Markdown links.` 负责提醒在使用网络工具后引用来源，与 `## File references` 中的全局格式规范职责不冲突，保持原样不变。
- 本次不改动宿主或其他预设的系统提示词，也不涉及前端 UI 交互变更。
