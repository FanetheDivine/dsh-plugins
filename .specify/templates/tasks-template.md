---
description: "Task list template for feature implementation"
---

# Tasks: [FEATURE NAME]

**Input**: Design documents from `/specs/[###-feature-name]/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, optional `data-model.md`, `contracts/`, `quickstart.md`

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: User story label (`[US1]`, `[US2]`, ...) inside User Story phases only
- Tag verification tasks with `[Unit: Function I/O]` or `[Real-Device: DSH]` when applicable
- Include exact repository-relative file paths (`packages/<pkg>/...` or root paths)

## Phase 1: Setup & Foundational

**Purpose**: Shared prerequisites before User Story work begins

- [ ] T001 Prepare prerequisite config/types in `packages/<pkg>/...`

**Checkpoint**: Commit Phase 1 after `pnpm format` with `[X]` markers.

---

## Phase 2: User Story 1 - [Title] (Priority: P1)

**Goal**: [What this story delivers]
**Independent Test**: [How to verify independently]

### Tests for User Story 1

> **Write tests FIRST and verify they FAIL before implementation (Constitution Principle II)**

- [ ] T002 [P] [US1] `[Unit: Function I/O]` Add unit/contract tests in `packages/<pkg>/tests/<name>.test.ts`

### Implementation for User Story 1

- [ ] T003 [P] [US1] Implement pure core logic in `packages/<pkg>/src/<module>.ts`
- [ ] T004 [US1] Wire host/client adapter in `packages/<pkg>/src/index.ts`

**Checkpoint**: Run `pnpm --filter <pkg-name> full-check`, format, and commit Phase 2 with `[X]` markers.

---

## Phase N: Polish, Cross-Package & Verification

**Purpose**: Sync docs, cross-package checks, and real-device verification

- [ ] TXXX [P] Update affected static docs (`packages/<pkg>/docs/`, `docs/`, `AGENTS.md`) per Constitution Principle III; add `.changeset/*.md` via `node scripts/add-changeset.ts` only when public-package releasable content changed (omit for repo/process/private/internal-only changes)
- [ ] TXXX Run `pnpm affected -- --base origin/main` and `pnpm --filter ...<pkg-name> full-check` (or `pnpm full-check` for root changes) per Constitution Principle IV
- [ ] TXXX `[Real-Device: DSH]` Run isolated `real-device-test` with `--pkg <pkg>` when host/client/config/dependency behavior changed, and keep GUI running for user review

## Dependencies & Execution Order

- Each phase MUST correspond to its own git commit after `pnpm format`, including `[X]` markers in `tasks.md`.
- Within each User Story, test tasks execute before implementation tasks.
- Cross-package dependency changes (e.g., `packages/meta-tools` -> `packages/lark-bridge`) MUST verify downstream dependents before acceptance.
