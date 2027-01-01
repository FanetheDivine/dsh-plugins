# Feature Specification: 为全仓 6 个插件子包补齐精简版 AGENTS.md

**Feature Branch**: `docs/005-package-agents-md`

**Created**: 2027-01-01

**Status**: Draft

**Input**: User description: "补齐全部 6 个 packages/<pkg>/AGENTS.md，保留各包专属简介、包内文档索引与包专属规则，与根 AGENTS.md 分工清晰且不重复通用章节。"

**涉及的包**: `practical-tool-bundle`、`skill-folder`、`better-mcp`、`meta-tools`、`lark-bridge`、`template`（以及根 `AGENTS.md`、`docs/template-conversion.md` 索引同步）

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 进入任意子包目录时自动获取包专属上下文 (Priority: P1)

开发者或 AI Agent 在 `packages/<pkg>/` 下开展需求、排障或文档维护时，希望通过该目录的 `AGENTS.md` 立即了解该包的定位、关键架构组成、包内全部技术文档索引（含专属 RDT 参考文档）及包专属规则，而无需翻找根文档或逐个枚举目录文件。

**Why this priority**: 这是本次补齐子包 `AGENTS.md` 的核心目标，覆盖全部 6 个子包的日常协作入口。

**Independent Test**: 逐一检查 6 个 `packages/<pkg>/AGENTS.md` 文件，确认每份文档都完整列出该包定位、现有包内文档的有效相对链接与包专属约束，且与根 `AGENTS.md` 无重复通用章节。

**Acceptance Scenarios**:

1. **Given** 仓库包含 6 个插件子包（`practical-tool-bundle`、`skill-folder`、`better-mcp`、`meta-tools`、`lark-bridge`、`template`），**When** Agent 进入任意子包目录加载 `AGENTS.md`，**Then** 能直接读到该包的功能定位、全部包内文档（`README.md`、`docs/*.md` 及存在的 `rdt/*.md`）的一句话索引，以及该包特有的构建/依赖/宪章补充约束。`[Unit: Function I/O]`
2. **Given** `packages/practical-tool-bundle/AGENTS.md` 已有 2 条专属宪章约束，**When** 补齐其项目说明与文档索引，**Then** 原有「工具变更性能与引用稳定」与「宿主 glob 与 grep 的替换」条款完整保留，且补充 5 个功能行总览与包内文档索引。`[Unit: Function I/O]`
3. **Given** `packages/meta-tools` 是唯一保留 `.d.ts` 声明的公共上游包且被 `packages/lark-bridge` 通过 `workspace:*` 依赖，**When** 阅读这两个包的 `AGENTS.md`，**Then** 明确标注两者的类型声明策略与包间依赖关系。`[Unit: Function I/O]`

---

### User Story 2 - 单一事实源与跨文档链接同步 (Priority: P2)

维护者希望根级 `AGENTS.md` 与子包 `AGENTS.md` 职责边界清晰，全仓文档链接均指向实际存在的目标文件，新增子包指南也同步提醒维护新包的 `AGENTS.md`。

**Why this priority**: 保持单一事实源可避免后续规则修改出现多处漂移，同时确保模板新增子包流程完整。

**Independent Test**: 核对根 `AGENTS.md`、各子包 `AGENTS.md`、`docs/template-conversion.md` 与 `packages/lark-bridge/docs/change-categories.md` 中的全部相对链接，确认均指向仓库内有效目标，且各子包 `AGENTS.md` 未复述根 `AGENTS.md` 的通用章节。

**Acceptance Scenarios**:

1. **Given** 根 `AGENTS.md` 已维护主工作区、Spec Kit 开发流程、提交规则与写作规范，**When** 审查 6 份子包 `AGENTS.md`，**Then** 子包 `AGENTS.md` 均只引用根 `AGENTS.md` 而不重复上述通用章节。`[Unit: Function I/O]`
2. **Given** `packages/lark-bridge/docs/change-categories.md` 引用了开发流程章节，**When** 检查其相对链接，**Then** 链接指向根 `AGENTS.md#开发流程`（`../../../AGENTS.md#开发流程`）。`[Unit: Function I/O]`
3. **Given** 维护者按 `docs/template-conversion.md` 从 `packages/template` 复制新包，**When** 按步骤清单操作，**Then** 清单明确提示更新新包的 `AGENTS.md`。`[Unit: Function I/O]`

---

### Edge Cases

- 子包 `AGENTS.md` 绝对不能进入任意包的发布 npm tarball（由各包 `package.json` 的 `files` 白名单与 `test:dist` 持续保障）。
- 仅当某个子包存在 `rdt/cases.md` 或 `rdt/pitfalls.md` 时才在对应文档索引中列出，避免死链（例如 `meta-tools` 与 `template` 无包专属 `rdt/*.md`）。
- 文档中不得出现本机绝对路径或仓库外路径，满足宪章原则 V（公开引用）。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 仓库 MUST 为全部 6 个插件子包提供 `packages/<pkg>/AGENTS.md`：`practical-tool-bundle`、`skill-folder`、`better-mcp`、`meta-tools`、`lark-bridge`、`template`。
- **FR-002**: 每份子包 `AGENTS.md` MUST 包含该包的「项目说明」与「文档索引」，覆盖该包实际存在的 `README.md`、`docs/*.md` 及包专属 `rdt/*.md`（若存在），全部使用仓库内有效相对路径。
- **FR-003**: 子包 `AGENTS.md` MUST 仅承载包专属信息（定位、架构组成、包内文档索引、构建/依赖/专属规则），并链接到根 `../../AGENTS.md` 与根宪章 `../../.specify/constitution.md`，禁止复述根级通用章节（主工作区、开发流程、提交规则、写作规范）。
- **FR-004**: `packages/practical-tool-bundle/AGENTS.md` MUST 完整保留现有的「工具变更性能与引用稳定」与「宿主 glob 与 grep 的替换」两条专属约束，并补充 5 个功能行总览与包内文档索引。
- **FR-005**: 存在特殊契约的子包 MUST 在其 `AGENTS.md` 中简明标出：
  - `packages/meta-tools`：保留 `.d.ts`（`pnpm build:types`）供其他包引用，修改公开导出需联动校验下游依赖方。
  - `packages/lark-bridge`：通过 `workspace:*` 依赖 `dsh-plugin-meta-tools`，发布前由 `pnpm pack` 改写为确切版本号，不携带 `lark-cli`。
  - `packages/template`：`private: true` 不发布到 npm，作为新增插件包的脚手架，并链接 `../../docs/template-conversion.md`。
- **FR-006**: 同步更新根 `AGENTS.md` 的包含包表与文档索引、`docs/template-conversion.md` 的新包创建步骤，以及 `packages/lark-bridge/docs/change-categories.md` 中指向开发流程的失效相对链接。
- **FR-007**: 全部新增与修改的文档 MUST 符合根 `AGENTS.md` 写作规范与宪章原则 III、V。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 6 个插件子包 100% 拥有 `packages/<pkg>/AGENTS.md`，且每份文档中列出的全部相对 Markdown 链接在仓库内均可解析到对应文件（0 死链）。
- **SC-002**: 6 份子包 `AGENTS.md` 中包内实际存在的 `README.md`、`docs/*.md`、`rdt/*.md` 索引覆盖率为 100%，且重复出现根级「主工作区」「开发流程」「提交规则」「写作规范」章节的数量为 0。
- **SC-003**: 变更仅涉及文档，全仓 `pnpm check:root` 与受影响校验通过（退出码 0），且 `AGENTS.md` 不会出现在任意包的发布 tarball 中。

## Assumptions

- 本次变更为纯文档变更（不修改任何运行时源码、构建配置或依赖），无需执行真机测试（`[Real-Device: DSH]` 不适用）。
- 根级通用流程与规范继续集中维护在根 `AGENTS.md`，子包 `AGENTS.md` 作为 DSH 自动叠加加载的包级补充说明。
- 本次同步修正 `packages/lark-bridge/docs/change-categories.md` 中已失效的 `../AGENTS.md#开发流程` 链接。
