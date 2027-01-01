---
description: "Task list for Worktree 仓库初始化指引与命令约定"
---

# Tasks: Worktree 仓库初始化指引与命令约定

**Input**: Design documents from `/specs/009-worktree-repo-init/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: User story label (`[US1]`, `[US2]`) inside User Story phases only
- Include exact repository-relative file paths

## Phase 1: User Story 1 - 在新建 worktree 后自动执行仓库初始化 (Priority: P1)

**Goal**: 在 `speckit-worktree-create` skill 中增加与包管理器解耦的「初始化仓库」步骤，确保新建 worktree 在进入 `/speckit-specify` 前完成初始化。
**Independent Test**: 审阅 `.agents/skills/speckit-worktree-create/SKILL.md` 并运行 `pnpm check:root`（含 `tests/package-agents-docs.test.ts` 技能文档卫生检查）。

### Implementation for User Story 1

- [ ] T001 [US1] 在 `.agents/skills/speckit-worktree-create/SKILL.md` 切换工作目录至 `WORKTREE_PATH` 之后、调用 `/speckit-specify` 之前新增独立的「初始化仓库」步骤，说明按项目约定（如 `AGENTS.md` 声明的仓库初始化命令）在 `WORKTREE_PATH` 完成初始化、复用已初始化 worktree（`IN_WORKTREE=true`）时跳过以及失败时报错并停止

**Checkpoint**: Run `pnpm check:root`, `pnpm format`, and commit Phase 1 with `[X]` markers.

---

## Phase 2: User Story 2 - 在仓库入口文档声明项目初始化命令 (Priority: P1)

**Goal**: 在根 `AGENTS.md` 的 `## 常用命令` 节声明本仓库的初始化命令 `pnpm i`，与通用 skill 步骤解耦。
**Independent Test**: 审阅 `AGENTS.md` 的 `## 常用命令` 节并运行 `pnpm check:root`（含 `tests/package-agents-docs.test.ts` 的 L0 单向层级与链接完整性测试）。

### Implementation for User Story 2

- [ ] T002 [US2] 在 `AGENTS.md` 的 `## 常用命令` 节首位添加 `- 仓库初始化：\`pnpm i\``，与其余条目格式一致且不新增指向 `.agents/skills/` 的链接

**Checkpoint**: Run `pnpm check:root`, `pnpm format`, and commit Phase 2 with `[X]` markers.

---

## Phase 3: Polish & Final Verification

**Purpose**: 核对文档规范与全仓质量门禁，确认验收就绪。

- [ ] T003 按 `specs/009-worktree-repo-init/quickstart.md` 与 `.specify/constitution.md` 原则 III、V 复核 `AGENTS.md` 与 `.agents/skills/speckit-worktree-create/SKILL.md`（零断链、零越界链接、零本机绝对路径、无 `.changeset/*.md`）
- [ ] T004 运行 `pnpm affected -- --base origin/main`、`pnpm check:root` 与 `pnpm full-check`，确认根级与全仓校验及 `tests/package-agents-docs.test.ts` 全部通过

**Checkpoint**: Run `pnpm format` and commit Phase 3 with `[X]` markers.

## Dependencies & Execution Order

- **MVP Scope**: Phase 1（US1）+ Phase 2（US2）共同交付完整解耦的 worktree 仓库初始化流程。
- **Story Dependencies**: US1（`.agents/skills/speckit-worktree-create/SKILL.md`）与 US2（`AGENTS.md`）修改独立文件，无先后阻塞，按 Phase 1 -> Phase 2 -> Phase 3 顺序提交。
- **Commit Rule**: Each phase MUST correspond to its own git commit after `pnpm format`, including `[X]` markers in `specs/009-worktree-repo-init/tasks.md`.
