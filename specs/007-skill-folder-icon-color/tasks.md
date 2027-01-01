---
description: "Task list for deepening skill-folder sidebar icon color"
---

# Tasks: 加深 skill-folder 侧边栏快捷按钮图标颜色

**Input**: Design documents from `specs/007-skill-folder-icon-color/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

**Organization**: Single focused P1 user story plus final real-device verification and quality gate phase.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: User story identifier (`US1`)
- Exact repository-relative file paths included in every task

## Phase 1: User Story 1 - 侧边栏底部 skill-folder 图标颜色加深且保持主题自适应 (Priority: P1) 🎯 MVP

**Goal**: 将侧边栏底部 `skill-folder` 快捷按钮图标前景色切换为宿主原生 `--dsw-alias-menu-icon`，在浅色主题下视觉加深一档并在深色主题下自动切换为高对比度浅色，同时保持按钮尺寸、交互与无障碍行为不变。

**Independent Test**: 在隔离真机 DSH 宿主中执行 `packages/skill-folder/rdt/browser-test.ts` 用例 `C0`，验证浅色与深色主题下按钮计算前景色及渲染截图。

### Tests for User Story 1

> **NOTE**: 按 `docs/testing.md` 禁止编写 CSS 源码字面值单测；前端视觉计算色断言先写入隔离真机浏览器测试。

- [X] T001 [US1] 在 `packages/skill-folder/rdt/browser-test.ts` 的 `C0` 用例中补充浅色与深色主题计算色校验：解析当前页面 `--dsw-alias-menu-icon` 与 `--dsw-alias-label-secondary` 的实际 RGB 值，断言按钮浅色计算 `color` 等于 `--dsw-alias-menu-icon` 且亮度低于 `--dsw-alias-label-secondary`，深色计算 `color` 等于深色 `--dsw-alias-menu-icon` 且与浅色不同

### Implementation for User Story 1

- [X] T002 [US1] 在 `packages/skill-folder/src/client/sidebar-action.tsx` 将 `.sf-sidebar-action` 的 `color` 由 `var(--dsw-alias-label-secondary)` 调整为 `var(--dsw-alias-menu-icon)`
- [X] T003 [US1] 构建刷新 `packages/skill-folder/dist/client.js` 并运行 `pnpm --filter dsh-plugin-skill-folder full-check` 确认类型检查、lint、既有单元测试、构建产物新鲜度与 `package-pack` 全部通过

**Checkpoint**: User Story 1 实现与包级全量检查完成，可进入隔离真机验证。

---

## Phase 2: Polish & Cross-Cutting Concerns

**Purpose**: 在真实隔离 DSH 宿主上完成端到端真机回归与截图审查，确认交付前全量门禁通过。

- [ ] T004 按 `specs/007-skill-folder-icon-color/quickstart.md` 搭建 `skill-folder` 隔离真机环境，依次运行 `packages/skill-folder/rdt/run-test.ts` 与 `packages/skill-folder/rdt/browser-test.ts` 验证全部后端与前端用例通过且控制台零报错
- [ ] T005 检查真机输出截图（`c0-sidebar-expanded.png`、`c0-sidebar-rail.png`、`c0-sidebar-dark-switched.png`）并确认 `pnpm --filter dsh-plugin-skill-folder full-check` 退出码为 0

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (User Story 1)**: 可立即开始；按 `T001 -> T002 -> T003` 顺序执行。
- **Phase 2 (Polish & Real-Device Verification)**: 依赖 Phase 1 完成（`dist/client.js` 已构建且 `full-check` 通过），按 `T004 -> T005` 顺序执行。

### Implementation Strategy

- MVP 即为 User Story 1（Phase 1）加 Phase 2 隔离真机验证。
- 每个阶段完成后运行 `pnpm format` 并将阶段产出与对应任务的 `[X]` 勾选一并提交。
