---
description: "Task list for lark-bridge session takeover entries and visual marker"
---

# Tasks: lark-bridge 会话接管入口与视觉标识

**Input**: Design documents from `specs/008-lark-session-takeover/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`) inside User Story phases only
- Tag verification tasks with `[Unit: Function I/O]` or `[Real-Device: DSH]` when applicable
- Include exact repository-relative file paths (`packages/<pkg>/...` or root paths)

## Phase 1: Setup & Foundational

**Purpose**: 建立共享契约、服务端静默操作与变化日志、路由，以及客户端状态控制器和文案基础

- [X] T001 [P] `[Unit: Function I/O]` Add `packages/lark-bridge/tests/session-changes.test.ts` covering `SessionChangeRecord.id`, `SessionChangeRecord.time`, `SessionChangeRecord.action`, `SessionChangeRecord.sessionId`, `SessionChangeRecord.taskId`, `SessionChangeRecord.title`, file validation, dedupe append, read/remove and `session_change` escaping from `data-model.md` and `contracts/session-change-notice.md`.
- [X] T002 [P] `[Unit: Function I/O]` Add `packages/lark-bridge/tests/super-agent-session-control.test.ts` covering `applySessionAction`, `sessionControlStatus`, `SessionControlStatus.active`, `SessionControlStatus.available`, `SessionControlStatus.tasks`, `SessionControlStatus.dispatchSessionId`, `SessionControlRequest.sessionId`, `SessionControlRequest.action`, `SessionControlResult` and every Error Code in `data-model.md`.
- [X] T003 [P] `[Unit: Function I/O]` Add `packages/lark-bridge/tests/super-agent-routes.test.ts` covering `GET /lark-super-agent/session/status`, `POST /lark-super-agent/session/manage`, body limit and validation, loopback/origin/connection rejection, stable error responses and disposer cleanup from `contracts/session-control-http.md`.
- [X] T004 [P] `[Unit: Function I/O]` Extend `packages/lark-bridge/tests/managed-task-log.test.ts` and `packages/lark-bridge/tests/lark-super-agent-blocks.test.ts` for `<session_change>` injection, duplicate suppression by event-log marker, cleanup after injection and persistence across task release from `contracts/session-change-notice.md`.
- [X] T005 [P] `[Unit: Function I/O]` Add `packages/lark-bridge/tests/session-control-client.test.ts` covering the client status controller, status normalization, active gating, network-error retention, refresh after action, action error-code localization, toast dispatch and menu/command pure logic.
- [X] T006 [P] `[Unit: Function I/O]` Add `packages/lark-bridge/tests/lark-super-agent-index.test.ts` assertions that `lark-super-agent` registers session-control routes only when `webServer` is available and cleans them on dispose.
- [X] T007 Implement shared session-control contract in `packages/lark-bridge/src/lark-super-agent/session-control-contract.ts` with route paths, command name, `SessionControlRequest`, `SessionControlResult`, `SessionControlStatus` and Error Codes from `data-model.md`.
- [X] T008 Implement `SessionChangeRecord` storage and notice rendering in `packages/lark-bridge/src/lark-super-agent/session-changes.ts`, validating `id`, `time`, `action`, `sessionId`, `taskId` and `title` per `data-model.md`.
- [X] T009 Extend `packages/lark-bridge/src/lark-super-agent/api.ts` and `packages/lark-bridge/src/lark-super-agent/service.ts` with `applySessionAction`, `sessionControlStatus`, shared takeover validation and quiet change recording, keeping `manageSession` tool behavior unchanged.
- [X] T010 Extend `packages/lark-bridge/src/lark-super-agent/managed/task-log-injector.ts` and `packages/lark-bridge/src/sa-dispatch/prompt.ts` to inject, deduplicate and prune `<session_change>` notices and explain them to the dispatch session.
- [X] T011 Implement `packages/lark-bridge/src/lark-super-agent/routes.ts` and wire optional `webServer`/`connection` registration in `packages/lark-bridge/src/lark-super-agent/index.ts` using the loopback/origin protection and stable error replies.
- [X] T012 Implement `packages/lark-bridge/src/client/lark-super-agent/session-control-api.ts`, `session-status-controller.ts`, `session-ui-logic.ts` and `session-control.ts` with injected fetch/controller/notify dependencies and error-code mapping.
- [X] T013 Update `packages/lark-bridge/src/client/locales.ts` with zh and en keys for menu actions, `/manage` copy, success notices and all error codes, keeping key parity.
- [X] T014 Wire controller start/dispose into `packages/lark-bridge/src/client/index.ts` so status polling starts with the client plugin and cleans up on unload.

**Checkpoint**: Run `pnpm --filter dsh-plugin-lark-bridge check`, format, and commit Phase 1 with `[X]` markers.

---

## Phase 2: User Story 1 - 从会话菜单接管或取消接管会话 (Priority: P1)

**Goal**: 侧栏会话行菜单与对话头部更多菜单提供随状态切换的接管/取消接管动作
**Independent Test**: 隔离真机中通过两个菜单入口分别接管与取消接管，核对台账、菜单文案和静默日志

### Tests for User Story 1

> **Write tests FIRST and verify they FAIL before implementation (Constitution Principle II)**

- [X] T015 [P] [US1] `[Unit: Function I/O]` Add `packages/lark-bridge/tests/session-control-menu.test.ts` covering `session` and `sessionHeader` targets, managed-aware label selection, dispatch/archived hiding, explicit action selection, live `observe` sources, missing `contextMenus` graceful absence and localized success/error notice.
- [X] T016 [P] `[Real-Device: DSH]` Add `packages/lark-bridge/rdt/cases.md` browser cases for sidebar row menu and session header menu takeover/release.

### Implementation for User Story 1

- [X] T017 [US1] Implement `packages/lark-bridge/src/client/lark-super-agent/session-menu.ts` registering `ctx.contextMenus` contributions for `session` and `sessionHeader` gated by `SessionControlStatus.active`, `SessionControlStatus.available`, `SessionControlStatus.tasks` and `SessionControlStatus.dispatchSessionId`.
- [X] T018 [US1] Wire optional `contextMenus` and locale injection for the menu contribution in `packages/lark-bridge/src/client/index.ts`.

**Checkpoint**: Run `pnpm --filter dsh-plugin-lark-bridge full-check`, format, and commit Phase 2 with `[X]` markers.

---

## Phase 3: User Story 2 - 通过输入框 `/manage` 命令切换接管状态 (Priority: P2)

**Goal**: 输入框命令菜单提供单个 `/manage` 命令并按当前状态切换接管
**Independent Test**: 隔离真机中在未接管与已接管会话分别执行 `/manage`，核对状态、文案和静默日志

### Tests for User Story 2

> **Write tests FIRST and verify they FAIL before implementation (Constitution Principle II)**

- [X] T019 [P] [US2] `[Unit: Function I/O]` Add `packages/lark-bridge/tests/session-control-command.test.ts` covering the single `manage` contribution, localized label/description, active/dispatch/archived availability, missing `commandUi` graceful absence, `toggle` action dispatch, refresh and localized toast.
- [X] T020 [P] `[Real-Device: DSH]` Add `packages/lark-bridge/rdt/cases.md` browser case for `/manage` toggling in both directions and error feedback.

### Implementation for User Story 2

- [X] T021 [US2] Implement `packages/lark-bridge/src/client/lark-super-agent/session-command.ts` registering the single `manage` action through `ctx.commandUi` with gating and `toggle` invocation.
- [X] T022 [US2] Wire optional `commandUi` and locale injection for the command contribution in `packages/lark-bridge/src/client/index.ts`.

**Checkpoint**: Run `pnpm --filter dsh-plugin-lark-bridge full-check`, format, and commit Phase 3 with `[X]` markers.

---

## Phase 4: User Story 3 - 被接管会话的标题显示特殊样式 (Priority: P3)

**Goal**: 被接管会话的侧栏标题显示宿主链接蓝色并加粗，状态变化时即时更新
**Independent Test**: 隔离真机中接管、修改标题、取消接管并检查侧栏标题计算样式

### Tests for User Story 3

> **Write tests FIRST and verify they FAIL before implementation (Constitution Principle II)**

- [X] T023 [P] [US3] `[Unit: Function I/O]` Add `packages/lark-bridge/tests/session-control-style.test.ts` covering `managedSessionIds` selection from controller snapshots and safe session-id selector escaping without asserting CSS literals.
- [X] T024 [P] `[Real-Device: DSH]` Add `packages/lark-bridge/rdt/cases.md` browser cases for blue bold managed titles, rename persistence, release restoration and cleanup after disabling the `lark-super-agent` row.

### Implementation for User Story 3

- [X] T025 [US3] Implement `packages/lark-bridge/src/client/lark-super-agent/session-style.ts` managing the scoped style element, selector escaping, lifecycle cleanup and active/available gating.
- [X] T026 [US3] Wire the style effect in `packages/lark-bridge/src/client/index.ts` so it follows controller updates and clears on dispose or row disable.

**Checkpoint**: Run `pnpm --filter dsh-plugin-lark-bridge full-check`, format, and commit Phase 4 with `[X]` markers.

---

## Phase 5: Polish, Cross-Package & Verification

**Purpose**: 同步文档、补充真机后端用例、添加 changeset 并完成隔离真机与全量门禁

- [X] T027 [P] `[Real-Device: DSH]` Add backend RDT cases in `packages/lark-bridge/rdt/run-test.ts` for status/manage routes, quiet takeover/release without immediate delivery or wake, change-log injection on next pre-step and persistence after release.
- [X] T028 [P] `[Real-Device: DSH]` Add browser RDT cases in `packages/lark-bridge/rdt/browser-test.ts` for menu actions, `/manage`, title styling, row-disable gating and manual review session retention.
- [X] T029 [P] Update `packages/lark-bridge/README.md`, `packages/lark-bridge/docs/how-it-works.md`, `packages/lark-bridge/docs/dispatch-signals.md` and `packages/lark-bridge/docs/known-risks.md` for user-visible behavior, quiet change log, route ownership and selector risk.
- [X] T030 Add a verified changeset for `dsh-plugin-lark-bridge` via `node scripts/add-changeset.ts --pkg dsh-plugin-lark-bridge:minor --summary "为会话菜单和 /manage 命令增加接管与取消接管，并为被接管会话显示蓝色加粗标题"`.
- [X] T031 `[Real-Device: DSH]` Run isolated `real-device-test` with `node .agents/skills/real-device-test/scripts/setup-env.ts --pkg lark-bridge --json`, `run-test.ts` and `browser-test.ts`; keep the GUI running for user review when all checks pass.
- [X] T032 Run `pnpm format`, `pnpm affected -- --base origin/main` and `pnpm --filter dsh-plugin-lark-bridge full-check`; fix any failures and mark all tasks `[X]` before the final phase commit.

## Phase 6: Issue Follow-up - 会话接管文案调整

**Purpose**: 按 I-004 与 I-005 调整会话菜单与 `/manage` 命令文案

- [X] T033 [P] `[Real-Device: DSH]` Update `packages/lark-bridge/rdt/browser-test.ts` and `packages/lark-bridge/rdt/cases.md` to expect menu label「接管会话」and `/manage` label「接管」/ description「由调度会话接管此会话，或取消接管」.
- [X] T034 Update `packages/lark-bridge/src/client/locales.ts` zh/en keys and `packages/lark-bridge/docs/how-it-works.md` for the new menu and command copy.
- [X] T035 Run `pnpm format`, `pnpm affected -- --base origin/main`, `pnpm --filter dsh-plugin-lark-bridge full-check` and isolated `real-device-test`; mark `I-004` and `I-005` `Resolved` and commit.

## Dependencies & Execution Order

- Phase 1 establishes the contract, service methods, routes, change-log injection, client controller and locale keys; all user-story phases depend on it.
- Phase 2, Phase 3 and Phase 4 each depend on Phase 1 and touch separate client modules; they are committed sequentially and can be independently verified against the same controller.
- Phase 5 depends on all implementation phases and must run after their checkpoints.
- Each phase MUST correspond to its own git commit after `pnpm format`, including `[X]` markers in `tasks.md`.
- Within each User Story, test tasks execute before implementation tasks.
- Cross-package dependency changes do not apply; downstream `dsh-plugin-meta-tools` is only a runtime dependency of the package and is unaffected.
