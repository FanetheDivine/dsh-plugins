---
description: "Task list for 右侧栏悬浮抽屉"
---

# Tasks: 右侧栏悬浮抽屉

**Input**: Design documents from `/specs/001-rightbar-overlay-drawer/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `quickstart.md`

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: User story label (`[US1]`, `[US2]`) inside User Story phases only
- Tag verification tasks with `[Unit: Function I/O]` or `[Real-Device: DSH]` when applicable
- Include exact repository-relative file paths

## Phase 1: Setup & Foundational

**Purpose**: 为「体验优化」行新增第 8 个开关 `rightbarOverlay`，打通配置、状态路由、分包装载、配置面板与文案。

### Tests for Phase 1

- [X] T001 [P] `[Unit: Function I/O]` 在 `packages/practical-tool-bundle/tests/experience-optimization.test.ts` 补齐 `rightbarOverlay` 默认开启、关闭、缺省与非法值的解析断言
- [X] T002 [P] `[Unit: Function I/O]` 在 `packages/practical-tool-bundle/tests/client-experience-optimization.test.ts` 把配置草稿断言更新为 8 个开关并覆盖 `rightbarOverlay` 差异写入
- [X] T003 [P] `[Unit: Function I/O]` 在 `packages/practical-tool-bundle/tests/row-status.test.ts` 与 `packages/practical-tool-bundle/tests/status-route.test.ts` 断言 `rightbarOverlay` 状态读取、缺省与非法值回落
- [X] T004 [P] `[Unit: Function I/O]` 在 `packages/practical-tool-bundle/tests/client-status.test.ts` 断言 `rightbarOverlay` 按需加载与卸载 `client.rightbar-overlay.js`

### Implementation for Phase 1

- [X] T005 [P] 在 `packages/practical-tool-bundle/src/experience-optimization/index.ts` 为 `ExperienceOptimizationConfig`、`Config`、`ResolvedExperienceOptimizationConfig` 与 `resolveExperienceOptimizationConfig` 增加 `rightbarOverlay`，默认 `true` 且 `volatile`
- [X] T006 [P] 在 `packages/practical-tool-bundle/src/rows.ts` 的 `RowName` 与 `packages/practical-tool-bundle/src/row-status.ts` 的缺省值与 `readSwitch` 增加 `rightbarOverlay`
- [X] T007 [P] 在 `packages/practical-tool-bundle/src/client/status.ts` 增加 `ChunkKey` 与 `CHUNKS` 项，加载 `client.rightbar-overlay.js` 的 `installRightbarOverlay`；在 `packages/practical-tool-bundle/tsdown.config.ts` 的 `CLIENT_CHUNKS` 登记 `client.rightbar-overlay.js` 指向 `src/client/rightbar-overlay.ts`
- [X] T008 [P] 在 `packages/practical-tool-bundle/src/client/experience-optimization.tsx` 增加第 8 个开关字段、默认值与 `SWITCH_FIELDS` 顺序，并把注释中的七项改为八项
- [X] T009 [P] 在 `packages/practical-tool-bundle/src/client/locales.ts` 增加 `experienceOptimization.rightbarOverlay.label` 与 `hint` 的中英文文案，中文开关名使用「右侧栏悬浮覆盖」，英文使用 sentence case 的 `Right sidebar overlay`

**Checkpoint**: 运行 `pnpm --filter dsh-plugin-practical-tool-bundle full-check`，执行 `pnpm format` 后提交 Phase 1。

---

## Phase 2: User Story 1 - 右侧栏覆盖对话区而不压缩对话区 (Priority: P1)

**Goal**: 开关开启时右侧栏覆盖在对话区之上，对话区宽度不再因右侧栏展开、收起或变宽而变化。

**Independent Test**: 真机中记录中间列宽度，展开右侧栏并改变宽度，中间列宽度保持 0px 变化。

### Tests for US1

> **Write tests FIRST and verify they FAIL before implementation (Constitution Principle II)**

- [X] T010 [P] [US1] `[Unit: Function I/O]` 新建 `packages/practical-tool-bundle/tests/client-rightbar-overlay.test.ts`，覆盖 `data-model.md` 的 `Geometry Snapshot` 到 `Derived Values` 计算：`overlayActive`、`preferredWidth` 优先级、`width` 夹取、非法值回落，以及本地宽度偏好字符串解析在空串、非数字、负数下的回落

### Implementation for US1

- [X] T011 [US1] 在 `packages/practical-tool-bundle/src/client/rightbar-overlay.ts` 实现纯函数 `resolveRightbarOverlayState`，输入 `frameWidth`、`sidebarWidth`、`rightbarFullscreen`、`narrow`、`storedWidth`、`hostWidth`，输出 `overlayActive`、`preferredWidth` 与 `width`，其中 `minWidth` 常量取 `data-model.md` 的 `minWidth`、`preferredWidth` 按 `data-model.md` 的优先级解析，并导出 `RIGHTBAR_OVERLAY_STYLE_ID`、`RIGHTBAR_OVERLAY_WIDTH_KEY` 与本地宽度偏好字符串解析函数
- [X] T012 [US1] 在 `packages/practical-tool-bundle/src/client/rightbar-overlay.ts` 注入 `<style id="dsh-rightbar-overlay-style">`，以 frame 属性 `data-ptb-rightbar-overlay="on"` 限定：中间列 `grid-column: 2 / -1`、面板 `--dsh-sidebar-right-panel-width: var(--ptb-rightbar-width) !important`、`[data-rightbar-col]` 设 `pointer-events: none`；停用或卸载时移除样式与属性
- [X] T013 [US1] 在 `packages/practical-tool-bundle/src/client/rightbar-overlay.ts` 实现 `installRightbarOverlay`：定位 frame、观察框架与面板挂载与 `data-rightbar-fullscreen` 变化、写入 `--ptb-rightbar-width` 与覆盖标记，宿主全屏或窄屏时不启用；首次启用读取 `hostWidth`，读不到时用 `floor(frameWidth * 0.45)` 并经本地宽度偏好解析函数读取 `dsh-practical-tools.rightbar-overlay.width` 作为 `storedWidth`

**Checkpoint**: 运行 `pnpm --filter dsh-plugin-practical-tool-bundle full-check`，执行 `pnpm format` 后提交 Phase 2。

---

## Phase 3: User Story 2 - 右侧栏不越过左侧栏 (Priority: P1)

**Goal**: 右侧栏可拖到撑满对话区，最大宽度为框架宽度减左侧栏渲染宽度，左侧栏变化时即时收缩，左侧栏始终可见可操作。

**Independent Test**: 真机中把右侧栏拖到最宽，再展开、拖宽左侧栏并缩放窗口，右侧栏左边缘始终不越过左侧栏右边缘。

### Tests for US2

- [X] T014 [P] [US2] `[Unit: Function I/O]` 在 `packages/practical-tool-bundle/tests/client-rightbar-overlay.test.ts` 覆盖 `data-model.md` 的 `maxWidth`、`lowerBound`、`Drag Transition`：左侧栏展开宽度、窄轨宽度、左侧栏宽度为 0、可用宽度不足 300px、越界拖拽与非法指针增量

### Implementation for US2

- [X] T015 [US2] 在 `packages/practical-tool-bundle/src/client/rightbar-overlay.ts` 接管 `[data-side="rightbar"]` 手柄的捕获阶段 `pointerdown`，阻止宿主拖拽并实现指针捕获与逐帧宽度更新，把目标宽度夹在 `lowerBound` 与 `maxWidth` 之间并写回 `preferredWidth`，指针释放或取消时写入本地宽度偏好
- [X] T016 [US2] 在 `packages/practical-tool-bundle/src/client/rightbar-overlay.ts` 用 `ResizeObserver` 监听框架与左侧栏渲染宽度，实时重算 `sidebarWidth` 与 `maxWidth` 并收缩超界宽度；样式内把手柄定位到 `left: calc(100% - var(--ptb-rightbar-width)) !important`，并调整 `[data-side="sidebar"]` 与 `[data-side="rightbar"]` 命中条使二者在边界重合时不重叠

**Checkpoint**: 运行 `pnpm --filter dsh-plugin-practical-tool-bundle full-check`，执行 `pnpm format` 后提交 Phase 3。

---

## Phase 4: Polish, Docs & Verification

**Purpose**: 同步文档、真机用例与发布声明，并完成全量验证。

- [X] T017 [P] 更新 `packages/practical-tool-bundle/AGENTS.md` 的「体验优化」能力清单、`packages/practical-tool-bundle/docs/how-it-works.md` 的体验优化行与前端分包清单并同步分包数量与清单条目、新增右侧栏悬浮覆盖机制说明、`packages/practical-tool-bundle/docs/known-risks.md` 登记宿主属性与手柄结构依赖以及宿主可用空间不足时自动收起右侧栏的限制、`packages/practical-tool-bundle/README.md` 用户可见功能使用名称「右侧栏悬浮覆盖」
- [X] T018 [P] 更新 `packages/practical-tool-bundle/rdt/cases.md` 的 A3 与 E4 并新增右侧栏覆盖用例，在 `packages/practical-tool-bundle/rdt/browser-test.ts` 实现断言：中间列宽度不变、拖到最宽对齐左侧栏右缘、左侧栏展开后右侧栏收缩、无遮罩且点击对话区后右侧栏保持展开、开关关闭与重开分别恢复宿主挤压与覆盖、全屏与窄屏自动全屏保持原样、控制台零报错
- [X] T019 通过 `pnpm changeset:add -- --pkg practical-tool-bundle:minor --summary "新增右侧栏悬浮覆盖开关"` 添加 `.changeset/*.md`，说明中使用用户可见名称「右侧栏悬浮覆盖」
- [X] T020 运行 `pnpm affected -- --base origin/main` 与 `pnpm --filter dsh-plugin-practical-tool-bundle... full-check`
- [X] T021 `[Real-Device: DSH]` 在特性 worktree 运行 `node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json`、`gui-up.ts` 与 `browser-test.ts`，用例通过后保留隔离 GUI 并向用户提供 `guiUrl` 与状态文件路径

## Dependencies & Execution Order

- Phase 1 是所有后续阶段的前置，`rightbarOverlay` 开关与分包装载必须先生效。
- Phase 2 的 T010 先于 T011 至 T013，纯函数测试失败后再实现。
- Phase 3 依赖 Phase 2 的样式、frame 定位与宽度写入；T014 先于 T015 与 T016。
- Phase 4 的 T017 与 T018 可并行，T019 至 T021 在代码与文档完成后顺序执行。
- 每个 Phase MUST 对应一个独立 commit，提交前运行 `pnpm format` 并把本文件对应任务改为 `[X]`。
