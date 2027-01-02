---
description: "Task list for unified left sidebar icon tooltip behavior"
---

# Tasks: 侧栏图标统一提示行为

**Input**: Design documents from `specs/010-sidebar-icon-tooltip/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`) inside User Story phases only
- Tag verification tasks with `[Unit: Function I/O]` or `[Real-Device: DSH]` when applicable
- Include exact repository-relative file paths (`packages/<pkg>/...` or root paths)

## Phase 1: User Story 1 - 悬停或聚焦左侧栏图标立即显示统一提示 (Priority: P1)

**Goal**: 4 个左侧栏图标入口使用宿主 `Tooltip`，悬停与键盘聚焦均以 0ms 延迟显示与 `aria-label` 一致的提示，展开侧栏位于上方、窄栏位于右侧。
**Independent Test**: 对 `better-mcp`、`skill-folder` 与 `practical-tool-bundle` 的侧栏按钮执行悬停与键盘聚焦，核对提示出现时机、文案与 `data-side` 方向。

### Tests for User Story 1

> **Write tests FIRST and verify they FAIL before implementation (Constitution Principle II)**

- [ ] T001 [P] [US1] `[Real-Device: DSH]` Extend `packages/better-mcp/rdt/browser-test.ts` C1 to hover and keyboard-focus the sidebar button, assert the tooltip appears within 100ms with text equal to `aria-label`, `data-side="top"` when expanded and `data-side="right"` in the collapsed rail.
- [ ] T002 [P] [US1] `[Real-Device: DSH]` Extend `packages/skill-folder/rdt/browser-test.ts` C0 to assert the hover tooltip appears within 100ms, keyboard focus shows the tooltip immediately, and the collapsed rail tooltip uses `data-side="right"`.
- [ ] T003 [P] [US1] `[Real-Device: DSH]` Extend `packages/practical-tool-bundle/rdt/browser-test.ts` C1, C2 and C3 to assert both sidebar buttons show an immediate tooltip with text equal to `aria-label` on hover and focus, `data-side="top"` when expanded and `data-side="right"` in the collapsed rail.

### Implementation for User Story 1

- [ ] T004 [P] [US1] Wrap the sidebar button in `packages/better-mcp/src/client/index.tsx` with host `Tooltip` from `@deepseek-ai/dsh-client-ui-primitives`, using the same label as `aria-label`, `portal`, `side={wide ? 'top' : 'right'}`, `delayMs={0}` and `focusDelayMs={0}`.
- [ ] T005 [P] [US1] Change the sidebar `Tooltip` in `packages/skill-folder/src/client/sidebar-action.tsx` to `delayMs={0}` and `focusDelayMs={0}`, keeping `portal` and `side={wide ? 'top' : 'right'}`.
- [ ] T006 [P] [US1] Update the restart button `Tooltip` in `packages/practical-tool-bundle/src/client/restart.tsx` to `side={wide ? 'top' : 'right'}`, `delayMs={0}` and `focusDelayMs={0}`, keeping `portal` and existing suppression when the dialog or overlay is open.
- [ ] T007 [US1] Extend `SweepButtonProps` and `SweepButton` in `packages/practical-tool-bundle/src/client/sweeper.tsx` with the slot `wide` flag and set its `Tooltip` to `side={wide ? 'top' : 'right'}`, `delayMs={0}` and `focusDelayMs={0}`, keeping `portal` and suppression while the panel is open.

**Checkpoint**: Run `pnpm --filter dsh-plugin-better-mcp full-check`, `pnpm --filter dsh-plugin-skill-folder full-check`, `pnpm --filter dsh-plugin-practical-tool-bundle full-check`, `pnpm format`, and commit Phase 1 with `[X]` markers.

---

## Phase 2: User Story 2 - 侧栏图标不再出现浏览器原生 title 提示 (Priority: P1)

**Goal**: 移除侧栏按钮的原生 `title` 属性与图标 SVG `<title>`，悬停时只显示宿主 `Tooltip`。
**Independent Test**: 检查 4 个侧栏图标 DOM，确认按钮无 `title` 属性、图标无 `<title>` 元素，悬停时页面只渲染一个可见 `role="tooltip"` 气泡。

### Tests for User Story 2

> **Write tests FIRST and verify they FAIL before implementation (Constitution Principle II)**

- [ ] T008 [P] [US2] `[Real-Device: DSH]` Extend `packages/better-mcp/rdt/browser-test.ts` C1 to assert the sidebar button has no `title` attribute and hovering renders exactly one visible `role="tooltip"` element.
- [ ] T009 [P] [US2] `[Real-Device: DSH]` Extend `packages/practical-tool-bundle/rdt/browser-test.ts` C1 to assert both sidebar buttons have no `title` attribute, their icon SVGs contain no `<title>` element, and hovering renders exactly one visible `role="tooltip"` element.

### Implementation for User Story 2

- [ ] T010 [P] [US2] Remove the native `title` attribute from the sidebar button in `packages/better-mcp/src/client/index.tsx`, keeping `aria-label` as the accessible name.
- [ ] T011 [P] [US2] Remove the `<title>Restart</title>` element from `RestartIcon` in `packages/practical-tool-bundle/src/client/restart.tsx`, keeping the SVG `aria-hidden` and the button `aria-label`.

**Checkpoint**: Run `pnpm --filter dsh-plugin-better-mcp full-check`, `pnpm --filter dsh-plugin-practical-tool-bundle full-check`, `pnpm format`, and commit Phase 2 with `[X]` markers.

---

## Phase 3: User Story 3 - 窄栏下各插件图标纵向一致排列 (Priority: P2)

**Goal**: 4 个入口统一使用 `data-dsh-part="entry"` 与 `data-rail` 标记，窄栏下底部动作区纵向居中排列，任一插件单独启用时都生效。
**Independent Test**: 分别只启用清理会话按钮与启用全部入口，收起侧栏后核对底部动作区 `flexDirection`、图标居中与无横向溢出。

### Tests for User Story 3

> **Write tests FIRST and verify they FAIL before implementation (Constitution Principle II)**

- [ ] T012 [P] [US3] `[Real-Device: DSH]` Extend `packages/practical-tool-bundle/rdt/browser-test.ts` C3 and E6 to assert the collapsed rail footer actions use column direction and the sweep button stays centered without horizontal overflow, including while the restart button is disabled.

### Implementation for User Story 3

- [ ] T013 [P] [US3] Add an entry wrapper in `packages/practical-tool-bundle/src/client/sweeper.tsx` carrying `data-dsh-part="entry"` and `data-rail={wide ? undefined : 'rail'}`, move `data-dsh-part` off the button, and inject the shared collapsed rail column style in `installSweeper` with cleanup.
- [ ] T014 [P] [US3] Change the collapsed rail selector in `packages/better-mcp/src/client/ui.tsx` to match `[data-dsh-part="entry"][data-rail="rail"]` inside `[class*="footerActions"]`, keeping the column layout and centered gap.
- [ ] T015 [P] [US3] Change the collapsed rail selector in `packages/skill-folder/src/client/sidebar-action.tsx` to match `[data-dsh-part="entry"][data-rail="rail"]` inside `[class*="footerActions"]`, keeping the column layout and centered gap.
- [ ] T016 [P] [US3] Change the collapsed rail selector in `packages/practical-tool-bundle/src/client/restart.tsx` to match `[data-dsh-part="entry"][data-rail="rail"]` inside `[class*="footerActions"]`, keeping the column layout, centered gap and mobile ordering rules.

**Checkpoint**: Run all three package `full-check` commands, `pnpm format`, and commit Phase 3 with `[X]` markers.

---

## Phase 4: Polish, Documentation & Verification

**Purpose**: 同步机制文档、用户说明、真机用例清单与 changeset，完成全量门禁与隔离真机验证。

- [ ] T017 [P] Update `packages/better-mcp/docs/how-it-works.md` to document the immediate host `Tooltip`, expanded top and collapsed right placement, entry wrapper markers, and removed native title for the sidebar action.
- [ ] T018 [P] Update `packages/better-mcp/README.md` to mention the sidebar entry's immediate hover and focus tooltip.
- [ ] T019 [P] Update `packages/skill-folder/docs/how-it-works.md` to document the immediate host `Tooltip`, expanded top and collapsed right placement, and entry wrapper markers for the sidebar shortcut.
- [ ] T020 [P] Update `packages/skill-folder/README.md` to mention the sidebar shortcut's immediate hover and focus tooltip.
- [ ] T021 [P] Update `packages/practical-tool-bundle/docs/how-it-works.md` to document the shared immediate host `Tooltip`, expanded top and collapsed right placement, entry wrapper markers, removal of native titles, and collapsed rail column layout for the restart and sweep buttons.
- [ ] T022 [P] Update `packages/practical-tool-bundle/README.md` to mention the sidebar buttons' immediate hover and focus tooltip.
- [ ] T023 [P] Update `packages/better-mcp/rdt/cases.md` C1 assertions for no native `title`, immediate tooltip, placement direction, and single tooltip.
- [ ] T024 [P] Update `packages/skill-folder/rdt/cases.md` C0 assertions for immediate hover and focus tooltip and collapsed rail placement direction.
- [ ] T025 [P] Update `packages/practical-tool-bundle/rdt/cases.md` C1, C2, C3 and E6 assertions for no native `title`, immediate tooltip, placement direction, single tooltip, and collapsed rail column layout.
- [ ] T026 Add a patch changeset with `node scripts/add-changeset.ts --pkg better-mcp:patch --pkg skill-folder:patch --pkg practical-tool-bundle:patch --name sidebar-icon-tooltip --summary "统一侧栏图标提示为立即显示的宿主 Tooltip"` producing `.changeset/sidebar-icon-tooltip.md`.
- [ ] T027 Run `pnpm affected -- --base origin/main` and `pnpm --filter dsh-plugin-better-mcp full-check`, `pnpm --filter dsh-plugin-skill-folder full-check`, `pnpm --filter dsh-plugin-practical-tool-bundle full-check`, plus `pnpm changeset status`.
- [ ] T028 [P] `[Real-Device: DSH]` Run the isolated `real-device-test` browser suite with `--pkg better-mcp` and keep the GUI running for user review.
- [ ] T029 [P] `[Real-Device: DSH]` Run the isolated `real-device-test` browser suite with `--pkg skill-folder` and keep the GUI running for user review.
- [ ] T030 [P] `[Real-Device: DSH]` Run the isolated `real-device-test` browser suite with `--pkg practical-tool-bundle` and keep the GUI running for user review.

**Checkpoint**: Run `pnpm format`, verify all checks and real-device suites pass, and commit Phase 4 with `[X]` markers.

---

## Dependencies & Execution Order

- **MVP Scope**: Phase 1（US1）与 Phase 2（US2）共同交付「立即宿主 Tooltip + 去除原生 title」的核心需求；Phase 3（US3）补齐窄栏统一排列。
- **Story Dependencies**: US1、US2、US3 修改相同组件文件但按 Phase 1 -> Phase 2 -> Phase 3 顺序提交，后一阶段基于前一阶段结果继续；US2 与 US3 的测试任务在各阶段实现之前执行。
- **Verification Dependencies**: Phase 4 的包级 `full-check` 在全部实现与文档完成后执行；三包隔离真机测试分别在各自 `full-check` 通过后运行，可并发执行。
- **Commit Rule**: Each phase MUST correspond to its own git commit after `pnpm format`, including `[X]` markers in `specs/010-sidebar-icon-tooltip/tasks.md`.
- **No data-model / contracts**: 本次不涉及业务数据实体或新增外部接口，任务中无 `Entity.field` 引用。
