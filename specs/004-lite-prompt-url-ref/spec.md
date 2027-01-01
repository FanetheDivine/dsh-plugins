# Feature Specification: Lite Prompt Resource References Section

**Feature Branch**: `feat/004-lite-prompt-url-ref`

**Created**: 2027-01-02

**Status**: Draft

**Affected Packages**: `packages/practical-tool-bundle`

**Input**: User description: "简洁模式的系统提示词 里 File Rerfence一节描述文件引用的规范。加一条url"

## Clarifications

### Session 2027-01-02

- Q: 在简洁模式系统提示词末尾引用规范段落中新增的 URL 规则具体指哪一类规范？ → A: 选项 A：外部网页 URL 引用规范，规定回复中的 HTTP/HTTPS URL 必须写成含完整协议（`http://` 或 `https://`）的 Markdown 链接（如 `[Example](https://example.com)`），且独立于 `web` 开关生效。
- Q: 段落标题与条目组织方式是否需要调整（`I-001`）？ → A: 将标题改为 `## Resource references`（资源引用），并按三段式组织条目：第一条统一规定以 `[label](destination)` 形式引用资源，第二条规定本地文件与行号格式，第三条规定外部 URL 格式。

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 简洁模式系统提示词以三段式规范本地文件与 URL 资源引用 (Priority: P1)

在简洁模式会话中，系统提示词末尾的 `## Resource references` 段落按“总纲 -> 本地文件 -> URL”三段式结构统一规范资源引用格式：先规定所有资源引用必须写作 Markdown 链接 `[label](destination)`，再分别给出平台专属的本地文件/代码行引用规则与完整协议外部 URL 引用规则，确保模型在所有平台及开关配置下均输出可点击且格式统一的链接。

**Why this priority**: 该段落直接约束简洁模式下模型输出本地文件与外部 URL 链接的格式，是本需求的唯一核心交付。

**Independent Test**: 通过 `[Unit: Function I/O]` 调用 `buildFileReferencesSection` 与 `buildLiteCompletePrompt`，分别校验 `win32`、`linux`、`darwin` 平台及 `subagent`/`web` 四种开关组合下的标题与三段式结构输出。

**Acceptance Scenarios**:

1. **Given** 运行平台为 `win32`，**When** 构建简洁模式完整静态系统提示词，**Then** 末尾段落以 `## Resource references` 开头并包含 3 条顶层规则：资源引用总纲、Windows 本地文件与行号规则（含盘符正斜杠示例）、含完整 `http://`/`https://` 协议的 URL 规则（含示例）。
2. **Given** 运行平台为 `linux` 或 `darwin`，**When** 构建简洁模式完整静态系统提示词，**Then** 末尾段落以 `## Resource references` 开头并包含 3 条顶层规则：资源引用总纲、POSIX 本地文件与行号规则（含 `/` 绝对路径示例）、含完整 `http://`/`https://` 协议的 URL 规则（含示例）。
3. **Given** `subagent` 与 `web` 开关处于任意组合，**When** 构建简洁模式完整静态系统提示词，**Then** 末尾 `## Resource references` 段落始终完整保留上述 3 条规则，且不引用 `web_search` 或 `web_fetch` 工具名。

---

### Edge Cases

- 在 `win32` 与 POSIX（`linux` / `darwin`）平台下，本地文件条目继续严格隔离跨平台路径示例（Windows 段落不出现 POSIX 根路径文件链接示例，POSIX 段落不出现 Windows 盘符文件链接示例）。
- 当 `web` 开关关闭时，URL 条目中不得提及已隐藏的 `web_search` / `web_fetch` 工具名。
- 系统提示词段保持 `complete: true`、`interpolate: false`，不得引入模板占位符 `{{`、多余连续空行（`\n\n\n`）或尾随换行。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST 将简洁模式系统提示词末尾的引用规范段落标题设为 `## Resource references`。
- **FR-002**: System MUST 在 `## Resource references` 段内按 3 条顶层列表项组织内容：
  1. 总纲：规定所有资源引用必须写作 Markdown 链接 `[label](destination)`。
  2. 本地文件：规定 `[label]` 为短文件名或相对路径（行号加 `:10` / `:10-20`）、`(destination)` 为平台专属绝对路径（省略 `file://`；Windows 盘符正斜杠且省略前导 `/`；POSIX 以 `/` 开头；行号加 `#L10` / `#L10-L20`）并附平台正向示例。
  3. URL：规定 `(destination)` 必须包含完整 `http://` 或 `https://` 协议并附正向示例（如 `[Example](https://example.com)`）。
- **FR-003**: System MUST 在 Windows（`win32`）与 POSIX（`linux`、`darwin`）平台共用一致的总纲条目与 URL 条目，并保持独立于 `subagent` 与 `web` 开关生效，不提及非简洁模式自带工具名或具体 shell 工具名。
- **FR-004**: System MUST 同步更新 `packages/practical-tool-bundle/tests/codex-behavior.test.ts` 的结构与契约断言、`packages/practical-tool-bundle/docs/how-it-works.md` 的简洁模式系统提示词说明及 `.changeset/*.md`。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `buildFileReferencesSection` 与 `buildLiteCompletePrompt` 在 `win32`、`linux`、`darwin` 平台及 4 种 `subagent`/`web` 开关组合下均稳定输出 `## Resource references` 标题与 3 条顶层规则，且 `packages/practical-tool-bundle` 的 `full-check` 与根级 `check:root` 全部通过。
- **SC-002**: 段落保持英文、简洁肯定句与 `MUST` 强约束风格，跨平台本地路径隔离与 `## Using your tools` 开关裁剪行为保持正常。

## Assumptions

- 保留导出函数名 `buildFileReferencesSection` 以避免对现有内部调用与测试导入造成不必要破坏。
- `WEB_TOOLS_RULE` 中的 `cite used URLs as Markdown links.` 侧重在使用网络工具后引用来源，与 `## Resource references` 的全局格式规范职责不冲突，保持原样不变。
- 本次仅改动 `packages/practical-tool-bundle` 简洁模式静态系统提示词，不涉及其他预设或前端界面变更。
