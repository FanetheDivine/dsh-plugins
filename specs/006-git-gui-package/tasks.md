---
description: "Task list for adding dsh-plugin-git-gui placeholder package and publishing 0.1.0 to npm"
---

# Tasks: Add `dsh-plugin-git-gui` Placeholder Package

**Input**: Design documents from `/specs/006-git-gui-package/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: User story label (`[US1]`, `[US2]`) inside User Story phases only
- Tag verification tasks with `[Unit: Function I/O]` or `[Real-Device: DSH]` when applicable
- Include exact repository-relative file paths (`packages/git-gui/...` or root paths)

## Phase 1: Setup & Foundational

**Purpose**: Create package manifest, build/type/test configuration, and bundle patch for `packages/git-gui`.

- [X] T001 [P] Create public package manifest (`name: "dsh-plugin-git-gui"`, `version: "0.1.0"`, `catalog:` devDependencies, no `private`) in `packages/git-gui/package.json`
- [X] T002 [P] Create Cordis bundle patch inserting `dsh-plugin-git-gui` in `packages/git-gui/cordis.patch.yml`
- [X] T003 [P] Create TypeScript project configs in `packages/git-gui/tsconfig.json`, `packages/git-gui/tsconfig.host.json`, `packages/git-gui/tsconfig.client.json`, and `packages/git-gui/tsconfig.test.json`
- [X] T004 [P] Create host + browser dual build config (`tsdown --minify`, no `.d.ts`, `CLIENT_ID = 'dsh-plugin-git-gui'`) in `packages/git-gui/tsdown.config.ts`
- [X] T005 [P] Create Vitest `code` and `dist` project config in `packages/git-gui/vitest.config.ts`
- [X] T006 Run `pnpm install` to register `packages/git-gui` in `pnpm-lock.yaml`

**Checkpoint**: Commit Phase 1 after `pnpm format` with `[X]` markers.

---

## Phase 2: User Story 1 - Create `dsh-plugin-git-gui` Package in Monorepo (Priority: P1)

**Goal**: Deliver minimal loadable host & client entries, bilingual metadata/dictionaries, unit & pack boundary tests, package docs, and isolated RDT scripts in `packages/git-gui`, plus root registrations.
**Independent Test**: `[Unit: Function I/O]` Run `pnpm --filter dsh-plugin-git-gui full-check` and `pnpm full-check`.

### Tests for User Story 1

> **Write tests FIRST before implementation (Constitution Principle II)**

- [X] T007 [P] [US1] `[Unit: Function I/O]` Create build freshness & pack report helpers in `packages/git-gui/tests/support/dist-freshness.ts` and `packages/git-gui/tests/support/pack-report.ts`
- [X] T008 [P] [US1] `[Unit: Function I/O]` Add host/client activation and bilingual locale parity unit tests in `packages/git-gui/tests/plugin.test.ts`
- [X] T009 [P] [US1] `[Unit: Function I/O]` Add build freshness, pack report parser, and `npm pack --dry-run` tarball boundary tests in `packages/git-gui/tests/dist-freshness.test.ts`, `packages/git-gui/tests/pack-report.test.ts`, and `packages/git-gui/tests/package-pack.test.ts`

### Implementation for User Story 1

- [X] T010 [P] [US1] Create plugin constant and minimal host entry (`name`, `inject`, `Config`, `apply`) in `packages/git-gui/src/constants.ts` and `packages/git-gui/src/index.ts`
- [X] T011 [P] [US1] Create bilingual frontend dictionary (`zh`/`en`, `LocaleNamespaceMap`) and minimal browser entry in `packages/git-gui/src/client/locales.ts` and `packages/git-gui/src/client/index.ts`
- [X] T012 [P] [US1] Create bilingual package metadata resources (`meta.title`, `meta.description`) in `packages/git-gui/locale/zh.json` and `packages/git-gui/locale/en.json`
- [X] T013 [P] [US1] Create package public readme, package `AGENTS.md`, and static technical docs in `packages/git-gui/README.md`, `packages/git-gui/AGENTS.md`, `packages/git-gui/docs/how-it-works.md`, and `packages/git-gui/docs/known-risks.md`
- [X] T014 [P] [US1] Create isolated RDT customization, test cases doc, and executable backend/browser drivers (`100755`, LF, `-h`/`--help`) in `packages/git-gui/rdt/env-config.ts`, `packages/git-gui/rdt/cases.md`, `packages/git-gui/rdt/run-test.ts`, and `packages/git-gui/rdt/browser-test.ts`
- [X] T015 [US1] Register `packages/git-gui` in root `AGENTS.md`, `README.md`, `docs/development.md`, and `tests/package-agents-docs.test.ts`
- [X] T016 [US1] Run `pnpm --filter dsh-plugin-git-gui full-check` and `pnpm full-check` to verify all checks pass

**Checkpoint**: Run `pnpm full-check`, format, ensure `100755` executable bit on `packages/git-gui/rdt/run-test.ts` and `packages/git-gui/rdt/browser-test.ts`, and commit Phase 2 with `[X]` markers.

---

## Phase 3: User Story 2 - Real-Device Verification, Publish `0.1.0` to npm, and Bind Trusted Publisher (Priority: P1)

**Goal**: Verify `dsh-plugin-git-gui` loads cleanly in isolated real DSH host & Web GUI, publish `dsh-plugin-git-gui@0.1.0` to npm via `pnpm pack`, and bind GitHub Actions Trusted Publisher.
**Independent Test**: Isolated RDT passes (A1, C1, C2); `npm view dsh-plugin-git-gui version` returns `0.1.0`; `npm trust list dsh-plugin-git-gui` confirms `FanetheDivine/dsh-plugins` + `publish.yml`.

- [X] T017 [US2] `[Real-Device: DSH]` Run isolated `real-device-test` for `--pkg git-gui` (backend A1 + browser C1, C2) and clean up temporary RDT environment
- [X] T018 [US2] Pack `packages/git-gui` via `pnpm pack`, verify tarball manifest has no `catalog:`/`workspace:*` or internal directories, and reserve `dsh-plugin-git-gui` on npm (`0.0.0-stage` via `npm trust`; `0.1.0` publishes via `publish.yml` OIDC upon merge to `main`)
- [X] T019 [US2] Bind GitHub Actions Trusted Publisher (`npm trust github dsh-plugin-git-gui --repo FanetheDivine/dsh-plugins --file publish.yml --allow-publish -y`), verify via `npm view dsh-plugin-git-gui version` and `npm trust list dsh-plugin-git-gui`, and remove temporary tarball

**Checkpoint**: Format and commit Phase 3 `[X]` markers in `specs/006-git-gui-package/tasks.md`.

## Dependencies & Execution Order

- Phase 1 (Setup) -> Phase 2 (US1: Package implementation & root full-check) -> Phase 3 (US2: Real-device test, npm publish, Trusted Publisher binding).
- Each phase corresponds to one git commit after `pnpm format`, with completed tasks marked `[X]`.
- MVP scope equals all three phases since the goal is to create the monorepo package and reserve `dsh-plugin-git-gui@0.1.0` on npm.
