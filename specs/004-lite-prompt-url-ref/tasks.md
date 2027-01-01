---
description: "Task list for adding external HTTP/HTTPS URL Markdown link rule to concise mode File references prompt section"
---

# Tasks: Lite Prompt URL Rule in File References

**Input**: Design documents from `/specs/004-lite-prompt-url-ref/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: User story label (`[US1]`) inside User Story phases only
- Tag verification tasks with `[Unit: Function I/O]` when applicable
- Include exact repository-relative file paths

## Phase 1: User Story 1 - 简洁模式系统提示词规范外部 URL 的 Markdown 链接格式 (Priority: P1)

**Goal**: 在 Windows 与 POSIX 平台的简洁模式系统提示词 `## File references` 段落中新增外部 HTTP/HTTPS URL 的完整协议 Markdown 链接规范，且独立于 `subagent`/`web` 开关生效。
**Independent Test**: `[Unit: Function I/O]` 运行 `packages/practical-tool-bundle/tests/codex-behavior.test.ts`，验证 `win32`、`linux`、`darwin` 与 4 种开关组合下的输出契约。

### Tests for User Story 1

> **Write tests FIRST and verify they FAIL before implementation (Constitution Principle II)**

- [X] T001 [US1] `[Unit: Function I/O]` Add cross-platform and switch-independent HTTP/HTTPS URL Markdown link contract assertions in `packages/practical-tool-bundle/tests/codex-behavior.test.ts`

### Implementation for User Story 1

- [X] T002 [US1] Add shared `URL_REFERENCE_RULE` constant and include it in `WINDOWS_FILE_REFERENCES` and `POSIX_FILE_REFERENCES` in `packages/practical-tool-bundle/src/codex-behavior/prompts.ts`

**Checkpoint**: Run `pnpm --filter dsh-plugin-practical-tool-bundle exec vitest run tests/codex-behavior.test.ts`, format, and commit Phase 1 with `[X]` markers.

---

## Phase 2: Polish, Documentation & Verification

**Purpose**: 同步归属文档、声明版本变更并完成全量质量门禁验证

- [X] T003 [P] Update concise mode `## File references` description in `packages/practical-tool-bundle/docs/how-it-works.md`
- [X] T004 [P] Add patch changeset `.changeset/*.md` for `dsh-plugin-practical-tool-bundle` via `node scripts/add-changeset.ts`
- [X] T005 Run `pnpm affected -- --base origin/main`, `pnpm --filter dsh-plugin-practical-tool-bundle full-check`, and `pnpm changeset status` to verify all checks pass

**Checkpoint**: Format and commit Phase 2 with `[X]` markers.

## Dependencies & Execution Order

- Phase 1 (`T001` -> `T002`) is the complete MVP and must pass before Phase 2 starts.
- Within Phase 1, `T001` executes before `T002` and must be verified failing prior to implementation.
- Within Phase 2, `T003` and `T004` touch independent files and can run in parallel before `T005`.
- Each phase MUST correspond to its own git commit after `pnpm format`, including `[X]` markers in `specs/004-lite-prompt-url-ref/tasks.md`.

---

## Phase 3: Convergence

**Purpose**: 收敛 `I-001` 需求调整——更名段落标题为 `## Resource references` 并重组为三段式资源引用结构

- [ ] T006 `[Unit: Function I/O]` Update `buildFileReferencesSection` structural contract assertions in `packages/practical-tool-bundle/tests/codex-behavior.test.ts` to verify `## Resource references` heading and 3-bullet structure (general rule, local files rule, URL rule) per FR-001/FR-002/FR-003 (contradicts)
- [ ] T007 Refactor `packages/practical-tool-bundle/src/codex-behavior/prompts.ts` to use `## Resource references` heading and 3-bullet structure (`RESOURCE_REFERENCE_RULE`, platform local file rule, `URL_REFERENCE_RULE`) per FR-001/FR-002/FR-003 (contradicts)
- [ ] T008 [P] Update `packages/practical-tool-bundle/docs/how-it-works.md` and `.changeset/change-0a9f0c59.md` to reflect `## Resource references` heading and 3-bullet structure per FR-004 (partial)
- [ ] T009 Run `pnpm --filter dsh-plugin-practical-tool-bundle full-check`, `pnpm check:root`, `pnpm affected -- --base origin/main`, and `pnpm changeset status`, and mark `I-001` as `Resolved` in `specs/004-lite-prompt-url-ref/issues.md` per SC-001 (missing)

**Checkpoint**: Format and commit Phase 3 with `[X]` markers and `I-001` resolved.
