# Feature Specification: 补齐全仓子包 AGENTS.md 并调整组合包规则归属

**Feature Branch**: `docs/005-package-agents-md`

**Created**: 2027-01-01

**Status**: Draft

**Input**: User description: "补齐全部 6 个 packages/<pkg>/AGENTS.md，保留各包专属简介、包内文档索引与包专属契约；将组合包原 AGENTS.md 中的「工具变更性能与引用稳定」升格进入总宪章，「宿主 glob 与 grep 的替换」移入开发文档。"

**涉及的包**: `practical-tool-bundle`、`skill-folder`、`better-mcp`、`meta-tools`、`lark-bridge`、`template`（以及根 `.specify/constitution.md`、`AGENTS.md`、`docs/development.md`、`docs/template-conversion.md`）

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 进入任意子包目录时自动获取精简版包专属上下文 (Priority: P1)

开发者或 AI Agent 在 `packages/<pkg>/` 下开展需求、排障或文档维护时，希望通过该目录的 `AGENTS.md` 立即了解该包的功能定位、包内全部现有文档索引（`README.md`、`docs/*.md` 及存在的 `rdt/*.md`）以及该包特有的构建或依赖契约，且不重复根 `AGENTS.md` 的通用流程。

**Why this priority**: 覆盖全部 6 个插件子包的日常协作入口，与 DSH 的分层 `AGENTS.md` 加载机制天然匹配。

**Independent Test**: 逐一检查 6 个 `packages/<pkg>/AGENTS.md`，确认每份文档都完整列出该包定位、有效包内文档链接与包专属契约，且零重复根 `AGENTS.md` 通用章节。

**Acceptance Scenarios**:

1. **Given** 仓库包含 6 个插件子包（`practical-tool-bundle`、`skill-folder`、`better-mcp`、`meta-tools`、`lark-bridge`、`template`），**When** Agent 进入任意子包目录加载 `AGENTS.md`，**Then** 能直接读到该包的功能定位、包内全部现有文档的一句话索引，以及该包特有的构建、依赖或脚手架契约。`[Unit: Function I/O]`
2. **Given** `packages/meta-tools` 是唯一保留 `.d.ts` 的上游包且被 `packages/lark-bridge` 通过 `workspace:*` 依赖，**When** 阅读这两个包的 `AGENTS.md`，**Then** 明确标注两者的类型声明策略与包间依赖关系。`[Unit: Function I/O]`
3. **Given** 根 `AGENTS.md` 已维护主工作区、Spec Kit 开发流程、提交规则与写作规范，**When** 审查 6 份子包 `AGENTS.md`，**Then** 子包 `AGENTS.md` 均只链接根 `AGENTS.md` 与根宪章，不重复通用章节。`[Unit: Function I/O]`

---

### User Story 2 - 组合包原两条规则归属重构 (Priority: P1)

维护者希望全仓共享的硬性工程原则统一收口到根总宪章，而针对特定宿主版本行为的升级核对流程归入开发文档，保持宪章精炼且单一事实源清晰。

**Why this priority**: 明确区分全仓通用架构约束与宿主升级操作指引，消除规则散落与旧「原则 IX」失效引用。

**Independent Test**: 检查 `.specify/constitution.md`、`docs/development.md`、`packages/practical-tool-bundle/AGENTS.md` 与全部原引用点，确认两条规则各有唯一归属且所有引用链接有效。

**Acceptance Scenarios**:

1. **Given** 原 `packages/practical-tool-bundle/AGENTS.md` 包含「工具变更性能与引用稳定」，**When** 完成规则归属调整，**Then** 该规则进入根总宪章 `.specify/constitution.md` 成为原则 VIII，对全仓在会话作用域注册工具影子、调整限制或包装工具定义的能力统一生效，且不再在 `packages/practical-tool-bundle/AGENTS.md` 中重复正文。`[Unit: Function I/O]`
2. **Given** 原 `packages/practical-tool-bundle/AGENTS.md` 包含「宿主 glob 与 grep 的替换」，**When** 完成规则归属调整，**Then** 该核对步骤只归属于开发文档 `docs/development.md` 的依赖升级节，从宪章与 `packages/practical-tool-bundle/AGENTS.md` 中移出。`[Unit: Function I/O]`
3. **Given** 仓库中有 4 处旧文本仍引用「宪章原则 IX」（`docs/how-it-works.md`、`docs/known-risks.md`、`src/better-search/index.ts` 注释、`rdt/browser-test.ts` 注释），**When** 更新引用，**Then** 全部指向 `docs/development.md` 中对应小节，全仓不再残留「宪章原则 IX」失效引用。`[Unit: Function I/O]`

---

### User Story 3 - 跨文档索引与新增子包指南同步 (Priority: P2)

维护者希望根级 `AGENTS.md`、模板新增子包指南与子包文档中的交叉链接全部与新结构对齐。

**Why this priority**: 保证文档图谱零死链，且后续新建插件包时不会遗漏子包 `AGENTS.md`。

**Independent Test**: 校验本次涉及的全部 Markdown 相对链接与锚点均指向真实文件与标题。

**Acceptance Scenarios**:

1. **Given** `packages/lark-bridge/docs/change-categories.md` 第 17 行指向 `../AGENTS.md#开发流程`，**When** 修正相对链接，**Then** 链接指向根 `../../../AGENTS.md#开发流程`。`[Unit: Function I/O]`
2. **Given** `docs/template-conversion.md` 描述从 `packages/template` 新增插件包的步骤，**When** 同步更新步骤清单，**Then** 步骤明确包含更新新包的 `AGENTS.md`。`[Unit: Function I/O]`

---

### Edge Cases

- 子包 `AGENTS.md` 不在任意包的 `package.json` `files` 白名单内，不得进入发布 npm tarball。
- 仅在包内实际存在 `rdt/cases.md` 或 `rdt/pitfalls.md` 时才列入该包文档索引，避免 `meta-tools`、`template` 或 `better-mcp` 出现死链。
- 修订 `.specify/constitution.md` 时须按宪章治理规则递增语义化版本号与 `Last Amended` 日期，并同步更新治理表中的门禁说明。
- `packages/practical-tool-bundle/src/better-search/index.ts` 仅更新文件顶部注释，不改变任何运行时逻辑，但须运行 `pnpm --filter dsh-plugin-practical-tool-bundle full-check` 保持 `dist/` 新鲜与全检通过。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 仓库 MUST 为全部 6 个插件子包提供 `packages/<pkg>/AGENTS.md`：`practical-tool-bundle`、`skill-folder`、`better-mcp`、`meta-tools`、`lark-bridge`、`template`。
- **FR-002**: 每份子包 `AGENTS.md` MUST 包含该包的「项目说明」与「文档索引」，覆盖包内实际存在的 `README.md`、`docs/*.md` 及包专属 `rdt/*.md`（若存在），全部使用仓库内有效相对路径。
- **FR-003**: 子包 `AGENTS.md` MUST 仅承载包专属信息并通过链接指向根 `../../AGENTS.md` 与 `../../.specify/constitution.md`，禁止复述根级通用章节（主工作区、开发流程、提交规则、写作规范）。
- **FR-004**: 根总宪章 `.specify/constitution.md` MUST 将「工具变更性能与引用稳定」收录为正式原则（原则 VIII），按治理规则递增版本号，并移除原仅指向 `practical-tool-bundle` 的旧「包专属约束」占位原则（原则 III 已覆盖各包文档/说明存放位置）。
- **FR-005**: 「宿主 glob 与 grep 的替换」的升级核对与移除条件 MUST 只写入根开发文档 `docs/development.md` 的依赖升级章节，不得保留在总宪章或 `packages/practical-tool-bundle/AGENTS.md` 中。
- **FR-006**: 全仓原有 4 处指向「宪章原则 IX」的引用（`packages/practical-tool-bundle/docs/how-it-works.md`、`packages/practical-tool-bundle/docs/known-risks.md`、`packages/practical-tool-bundle/src/better-search/index.ts`、`packages/practical-tool-bundle/rdt/browser-test.ts`）MUST 同步更新为指向 `docs/development.md` 对应小节。
- **FR-007**: 存在特殊契约的子包 MUST 在其 `AGENTS.md` 中简明标出：
  - `packages/practical-tool-bundle`：5 个功能行总览及包内文档索引。
  - `packages/meta-tools`：保留 `.d.ts`（`pnpm build:types`）供其他包引用，修改公开导出需联动校验下游依赖方。
  - `packages/lark-bridge`：通过 `workspace:*` 依赖 `dsh-plugin-meta-tools`，发布前由 `pnpm pack` 改写为确切版本号，不携带 `lark-cli`。
  - `packages/template`：`private: true` 不发布到 npm，作为新增插件包的脚手架，并链接 `../../docs/template-conversion.md`。
- **FR-008**: 同步更新根 `AGENTS.md`、`docs/template-conversion.md` 与 `packages/lark-bridge/docs/change-categories.md` 中的相关索引和链接。
- **FR-009**: 全部新增与修改的文档和注释 MUST 符合根 `AGENTS.md` 写作规范与宪章原则 III、V。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 6 个插件子包 100% 拥有精简版 `packages/<pkg>/AGENTS.md`，全部相对 Markdown 链接在仓库内可解析（0 死链），且包内现有 `README.md`、`docs/*.md`、`rdt/*.md` 索引覆盖率 100%。
- **SC-002**: 「工具变更性能与引用稳定」仅在 `.specify/constitution.md` 维护单一事实源；「宿主 glob 与 grep 的替换」仅在 `docs/development.md` 维护单一事实源；全仓检索「原则 IX」命中数为 0。
- **SC-003**: `pnpm check:root` 与 `pnpm --filter dsh-plugin-practical-tool-bundle full-check` 均以退出码 0 通过（含产物新鲜度与 npm pack 校验）。

## Assumptions

- 本次变更不改变任何运行时逻辑，仅更新文档、宪章与 2 处源码/RDT 注释，无需执行隔离真机测试（`[Real-Device: DSH]` 不适用）。
- 「工具变更性能与引用稳定」进入总宪章原则 VIII 后，表述面向全仓所有注册工具影子、调整限制或包装工具定义的插件能力，并注明组合包中的参考实现文件与回归用例编号（E1、E9）。
- 「宿主 glob 与 grep 的替换」移入根 `docs/development.md` 的「依赖升级」节，便于每次升级 `@deepseek-ai/dsh` 版本时按统一升级清单逐项核对。
