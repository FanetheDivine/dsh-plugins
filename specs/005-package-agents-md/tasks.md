---
description: "Task list for per-package AGENTS.md and rule placement refactor"
---

# Tasks: 补齐全仓子包 AGENTS.md 并调整组合包规则归属

**Input**: Design documents from `specs/005-package-agents-md/`

**Prerequisites**: `plan.md`、`spec.md`、`research.md`、`quickstart.md`

**Organization**: 按用户故事与依赖顺序划分为 3 个可独立验证的实施阶段，每阶段对应一个 commit。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 涉及不同文件且无前置阻塞，可并行执行
- **[Story]**: 对应 `spec.md` 中的用户故事（`US1`、`US2`、`US3`）

---

## Phase 1: User Story 2 - 组合包规则归属重构 (Priority: P1)

**Goal**: 将「工具变更性能与引用稳定」升格为根总宪章原则 VIII，「宿主 glob 与 grep 的替换」移入根开发文档，并清零全仓旧「原则 IX」引用。

**Independent Test**: `vitest run tests/package-agents-docs.test.ts` 中规则归属与旧引用清零用例全部通过。

### Tests for User Story 2

- [ ] T001 [US2] Create rule-placement and stale-reference assertions in `tests/package-agents-docs.test.ts`

### Implementation for User Story 2

- [ ] T002 [US2] Promote 「工具变更性能与引用稳定」 as Principle VIII and bump version to `6.0.0` in `.specify/constitution.md`
- [ ] T003 [P] [US2] Add 「宿主 glob 与 grep 的替换」 upgrade check subsection under `## 依赖升级` in `docs/development.md`
- [ ] T004 [P] [US2] Update stale `原则 IX` link to `docs/development.md` in `packages/practical-tool-bundle/docs/how-it-works.md`
- [ ] T005 [P] [US2] Update stale `原则 IX` link to `docs/development.md` in `packages/practical-tool-bundle/docs/known-risks.md`
- [ ] T006 [P] [US2] Update stale `原则 IX` file-header comment to reference `docs/development.md` in `packages/practical-tool-bundle/src/better-search/index.ts`
- [ ] T007 [P] [US2] Update stale `原则 IX` comment to reference `docs/development.md` in `packages/practical-tool-bundle/rdt/browser-test.ts`

**Checkpoint**: 两条规则均在唯一事实源落位，全仓业务文档与代码中不再残留「原则 IX」。

---

## Phase 2: User Story 1 - 全仓 6 个子包精简版 AGENTS.md (Priority: P1) 🎯 MVP

**Goal**: 为全部 6 个插件子包提供精简版 `packages/<pkg>/AGENTS.md`，覆盖包定位、包内全部现有文档索引与包专属契约，不重复根 `AGENTS.md` 通用章节。

**Independent Test**: `vitest run tests/package-agents-docs.test.ts` 验证 6 包覆盖率 100%、包内文档索引 100%、全部相对链接有效且无重复通用章节。

### Tests for User Story 1

- [ ] T008 [US1] Add 6-package `AGENTS.md` coverage, link validity, index completeness, and no-duplication tests in `tests/package-agents-docs.test.ts`

### Implementation for User Story 1

- [ ] T009 [P] [US1] Refactor to lean package overview and doc index in `packages/practical-tool-bundle/AGENTS.md`
- [ ] T010 [P] [US1] Create lean package overview and doc index in `packages/skill-folder/AGENTS.md`
- [ ] T011 [P] [US1] Create lean package overview and doc index in `packages/better-mcp/AGENTS.md`
- [ ] T012 [P] [US1] Create lean package overview, `.d.ts` contract, and doc index in `packages/meta-tools/AGENTS.md`
- [ ] T013 [P] [US1] Create lean package overview, `workspace:*` contract, and doc index in `packages/lark-bridge/AGENTS.md`
- [ ] T014 [P] [US1] Create lean template scaffold notes and doc index in `packages/template/AGENTS.md`

**Checkpoint**: 6 个子包 `AGENTS.md` 全部就位且通过文档结构与链接单测。

---

## Phase 3: User Story 3 & Polish - 跨文档链接同步与质量门禁 (Priority: P2)

**Goal**: 同步根 `AGENTS.md`、`docs/template-conversion.md` 与 `packages/lark-bridge/docs/change-categories.md` 交叉链接，执行全量门禁验证。

**Independent Test**: `pnpm check:root` 与 `pnpm --filter dsh-plugin-practical-tool-bundle full-check` 退出码均为 0。

### Implementation for User Story 3 & Polish

- [ ] T015 [P] [US3] Sync package table and per-package `AGENTS.md` references in `AGENTS.md`
- [ ] T016 [P] [US3] Add updating new package `AGENTS.md` to checklist in `docs/template-conversion.md`
- [ ] T017 [P] [US3] Fix relative workflow link to `../../../AGENTS.md#开发流程` in `packages/lark-bridge/docs/change-categories.md`
- [ ] T018 Run `pnpm format`, `pnpm check:root`, and `pnpm --filter dsh-plugin-practical-tool-bundle full-check` per `specs/005-package-agents-md/quickstart.md`

---

## Dependencies & Execution Order

- **Phase 1 (US2)** 先于 **Phase 2 (US1)** 执行，确保 `packages/practical-tool-bundle/AGENTS.md` 重构前原两条规则已在根宪章和开发文档中落位。
- **Phase 2 (US1)** 中的 `T009`–`T014` 涉及 6 个独立子包文件，可全部并行执行。
- **Phase 3 (US3 & Polish)** 中的 `T015`–`T017` 可并行执行，最后执行 `T018` 完成门禁验证。
