---
description: "Task list for simplifying speckit-worktree-finish SKILL.md"
---

# Tasks: 精简 `speckit-worktree-finish` Skill 文档

**Input**: Design documents from `/specs/002-simplify-worktree-finish/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

**Organization**: 按 User Story 1（P1 MVP）与最终校验两阶段组织，每个实施阶段对应一次独立提交。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行执行（涉及不同文件，无前置依赖冲突）
- **[Story]**: 对应用户故事（`US1`）

## Phase 1: User Story 1 - 精简 `speckit-worktree-finish` Skill 文档 (Priority: P1) 🎯 MVP

**Goal**: 消除 `.agents/skills/speckit-worktree-finish/SKILL.md` 中的重复令牌段落、未使用变量与冗余表述，同时 100% 保留脚本调用、退出码分支、全部 PR 轮询令牌与安全禁令。

**Independent Test**: 文档行数 <= 65，6 个收尾脚本、10 类令牌与 3 条安全禁令完整保留，且 `pnpm check:root` 退出码为 0。

### Implementation for User Story 1

- [X] T001 [US1] 精简 `.agents/skills/speckit-worktree-finish/SKILL.md`：移除未使用的 `FEATURE_DIR` 变量与 Cleanup 中重复的 `MAIN_WORKTREE` 解释，将 `wait-pr-checks.ts` 与 `wait-pr-merge.ts` 的令牌处理合并为共享表格，将 `CHANGELOG.md` 对齐为受影响包的 `packages/<pkg>/CHANGELOG.md`，并保持全部 6 个 `node .specify/scripts/<name>.ts` 调用、退出码分支与安全禁令完整

**Checkpoint**: `.agents/skills/speckit-worktree-finish/SKILL.md` 精简完成并满足全部功能需求。

---

## Phase 2: Polish & Final Verification

**Purpose**: 按 `quickstart.md` 执行行数、内容清单、受影响范围与根级门禁验证。

- [ ] T002 按 `specs/002-simplify-worktree-finish/quickstart.md` 核对 `.agents/skills/speckit-worktree-finish/SKILL.md` 行数、6 个脚本调用、10 类轮询令牌与安全禁令，运行 `pnpm affected -- --base origin/main` 与 `pnpm check:root` 确认退出码为 0

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (US1)**: 无前置依赖，完成后即达到 MVP。
- **Phase 2 (Polish)**: 依赖 Phase 1 完成。

### Parallel Opportunities

- 本次仅修改单个目标文件 `.agents/skills/speckit-worktree-finish/SKILL.md`，Phase 1 与 Phase 2 按顺序串行执行。

### Implementation Strategy

- **MVP First & Full Delivery**: 完成 Phase 1 精简并在 Phase 2 通过 `quickstart.md` 全部验证后即可交付验收。
