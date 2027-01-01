# Feature Specification: Worktree 仓库初始化指引与命令约定

**Feature Branch**: `chore/009-worktree-repo-init`

**Created**: 2027-01-02

**Status**: Draft

**Affected Packages**: `[root]`

**Input**: User description: "`AGENTS.md` 的「常用命令」添加「仓库初始化：`pnpm i`」，`speckit-worktree-create` skill 里添加「初始化仓库」步骤，因为初始化仓库有时不仅需要下载依赖，还可能包含其他准备工作。"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 在新建 worktree 后自动执行仓库初始化 (Priority: P1)

开发者或 Agent 通过 `/speckit-worktree-create` 创建新的特性 worktree 后，依据 skill 指引在目标 worktree 中执行仓库初始化，使该 worktree 在进入后续开发、格式化、构建与测试阶段前处于可用状态。

**Why this priority**: 新建 worktree 缺少初始化步骤时，后续依赖安装或项目自定义初始化工作容易被遗漏，导致格式化、校验或构建失败。

**Independent Test**: 审阅 `.agents/skills/speckit-worktree-create/SKILL.md` 步骤清单，并确认其包含独立的仓库初始化步骤，明确说明执行时机、目标目录与复用已有 worktree 时的处理方式。

**Acceptance Scenarios**:

1. **Given** Agent 执行 `/speckit-worktree-create` 且 `create-worktree.ts` 新建了 worktree（`CREATED=true`），**When** 切换工作目录到 `WORKTREE_PATH` 后，**Then** Agent 按 skill 的初始化仓库步骤查找并执行项目约定的仓库初始化命令，完成后再进入 `/speckit-specify`。
2. **Given** Agent 在已有特性 worktree 内执行 `/speckit-worktree-create`（`IN_WORKTREE=true`），**When** 复用当前 worktree 时，**Then** 仅在工作区尚未初始化时执行初始化，避免无意义的重复操作。

---

### User Story 2 - 在仓库入口文档声明项目初始化命令 (Priority: P1)

开发者或 Agent 阅读仓库根 `AGENTS.md` 的 `## 常用命令` 节时，可以直接看到本仓库的「仓库初始化」命令为 `pnpm i`，从而将通用的「初始化仓库」流程步骤与本仓库的具体初始化命令解耦。

**Why this priority**: 不同仓库的初始化行为可能不仅限于安装依赖，将具体命令声明在仓库 `AGENTS.md` 中、在 skill 中保持通用指引，既满足当前仓库需求，也保留未来扩展其他初始化动作的灵活性。

**Independent Test**: 审阅 `AGENTS.md` 的 `## 常用命令` 节并运行根级文档守护测试 `tests/package-agents-docs.test.ts`，确认新增条目存在、格式一致且未破坏单向文档层级约束。

**Acceptance Scenarios**:

1. **Given** Agent 在新会话中加载根 `AGENTS.md`，**When** 查找仓库初始化命令，**Then** 在 `## 常用命令` 节中可见「仓库初始化：`pnpm i`」。
2. **Given** 仓库未来需要在初始化时增加依赖安装之外的其他命令，**When** 维护者更新 `AGENTS.md` 中的「仓库初始化」条目，**Then** 无需修改 `speckit-worktree-create` skill 即可让流程自动采用新的初始化命令。

---

### Edge Cases

- 在新建 worktree 执行初始化命令失败时，流程 MUST 报告错误并停止，不继续进入 `/speckit-specify`。
- 复用已有 worktree（`IN_WORKTREE=true`）且仓库未完成初始化时，仍应确保工作区可用后再继续。
- 修改 `AGENTS.md` 和 `.agents/skills/speckit-worktree-create/SKILL.md` 时，MUST 不引入断链、跨层反向链接或本机绝对路径。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 根 `AGENTS.md` 的 `## 常用命令` 节 MUST 包含条目「仓库初始化：`pnpm i`」，并与该节其余条目的列表格式和写作风格保持一致。
- **FR-002**: `.agents/skills/speckit-worktree-create/SKILL.md` MUST 在切换工作目录至 `WORKTREE_PATH` 之后、进入 `/speckit-specify` 之前包含独立的「初始化仓库」步骤。
- **FR-003**: `speckit-worktree-create` 的「初始化仓库」步骤 MUST 保持与具体包管理器解耦，指示执行者在 `WORKTREE_PATH` 中按项目约定（如 `AGENTS.md` 声明的仓库初始化命令）完成初始化，而非将 `pnpm i` 硬编码为唯一动作。
- **FR-004**: `speckit-worktree-create` 的「初始化仓库」步骤 MUST 明确处理失败场景（初始化失败时报告错误并停止）与复用已有 worktree 场景（`IN_WORKTREE` 为 `true` 时按需跳过或补齐初始化）。
- **FR-005**: 变更范围 MUST 保持 `AGENTS.md` 的 L0 单向引用约束，不添加指向 `.agents/skills/` 的链接。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `AGENTS.md` 的 `## 常用命令` 节明确列出仓库初始化命令 `pnpm i`，新增会话读取 `AGENTS.md` 即可直接定位该命令。
- **SC-002**: `.agents/skills/speckit-worktree-create/SKILL.md` 在进入 `/speckit-specify` 前明确要求在 `WORKTREE_PATH` 执行仓库初始化，且不硬编码具体包管理器命令。
- **SC-003**: 根级检查（含 `tests/package-agents-docs.test.ts` 与 Biome 格式化检查）全部通过，零断链、零越界链接、零本机绝对路径。

## Assumptions

- 本次变更仅调整流程指引（`.agents/skills/speckit-worktree-create/SKILL.md`）与仓库入口文档（`AGENTS.md`），不修改 `.specify/scripts/create-worktree.ts` 脚本行为。
- `speckit-worktree-create/SKILL.md` 保持现有英文指令语言与编号风格，与同目录其他 `speckit-*` skill 保持一致。
- 本次变更属于纯仓库流程与文档调整，不涉及公开插件包发布内容，因此无需添加 `.changeset/*.md`。
