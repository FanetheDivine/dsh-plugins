---
description: "Task list for sidebar directory file-resource redirect"
---

# Tasks: 侧栏目录文件资源打开重定向

**Input**: Design documents from `/specs/002-sidebar-dir-link/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `quickstart.md`

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: User story label (`[US1]`, `[US2]`) inside User Story phases only
- Tag verification tasks with `[Unit: Function I/O]` or `[Real-Device: DSH]` when applicable
- Include exact repository-relative file paths

## Phase 1: Setup & Foundational

**Purpose**: 建立目录资源打开模块的值类型与地址目标解析，供两个用户故事共用

- [X] T001 `[Unit: Function I/O]` 在 `packages/practical-tool-bundle/tests/client-sidebar-dir-resource.test.ts` 先写地址解析测试，覆盖本地 session/absolute `FileResourceTarget.sessionId`、`FileResourceTarget.path` 与远程 `FileResourceTarget.remote` 判定，并运行确认测试失败
- [X] T002 在 `packages/practical-tool-bundle/src/client/sidebar-file-tools/dir-resource-open.ts` 定义 `data-model.md` 的 `FileResourceTarget`、`ResolvedPath`、`OpenPlacement` 与 `DirectoryOpenPlan` 类型并实现本地文件资源目标解析，运行 T001 测试通过

**Checkpoint**: 运行 `pnpm format` 并提交 Phase 1，勾选 `[X]`。

---

## Phase 2: User Story 1 - 目录路径链接打开目录浏览 (Priority: P1)

**Goal**: 点击指向目录的文件资源时打开或聚焦目录浏览 Tab，工作区根目录走原生 `files` Tab，保留放置选项并复用同目录 Tab
**Independent Test**: `[Unit: Function I/O]` 用注入的路径解析函数与假 `sidebarRight` 断言目录改道、原生根目录、复用聚焦、重复打开与放置选项透传

### Tests for User Story 1

- [X] T003 `[Unit: Function I/O]` 在 `packages/practical-tool-bundle/tests/client-sidebar-dir-resource.test.ts` 先写目录打开测试，覆盖 `ResolvedPath.absolutePath`、`ResolvedPath.kind`、`ResolvedPath.workspaceRoot` 驱动的 `DirectoryOpenPlan.kind`、`DirectoryOpenPlan.params`、`DirectoryOpenPlan.placement`，验证 `OpenPlacement.destination`、`OpenPlacement.paneId`、`OpenPlacement.replaceTab`、`OpenPlacement.openMode`、`OpenPlacement.preferNewPane`、`OpenPlacement.revealIfOpened` 透传，以及重复点击聚焦已有 Tab，运行确认测试失败

### Implementation for User Story 1

- [X] T004 `[US1]` 在 `packages/practical-tool-bundle/src/client/sidebar-file-tools/dir-resource-open.ts` 实现目录打开计划与 `openResource`/`openResourceIn` 包装，调用 `apiResolvePath` 判定目录，工作区根目录打开原生 `files` Tab，其他目录打开或聚焦 `dsh-sft-dir-browser` Tab，运行 T003 测试通过
- [X] T005 `[US1]` 在 `packages/practical-tool-bundle/src/client/sidebar-file-tools/index.tsx` 的 `mountSidebarRightFeatures` 内安装目录资源打开重定向并在清理函数中卸载

**Checkpoint**: 运行 `pnpm --filter dsh-plugin-practical-tool-bundle full-check`、`pnpm format` 并提交 Phase 2，勾选 `[X]`。

---

## Phase 3: User Story 2 - 文件与非目录目标保持宿主行为 (Priority: P2)

**Goal**: 文件、解析失败、非文件资源与远程目标保持宿主原打开流程，卸载后恢复原方法
**Independent Test**: `[Unit: Function I/O]` 断言宿主原方法收到原参数、远程地址跳过、解析失败回退与卸载还原

### Tests for User Story 2

- [X] T006 `[Unit: Function I/O]` 在 `packages/practical-tool-bundle/tests/client-sidebar-dir-resource.test.ts` 先写回退测试，覆盖非文件资源同步直通、`ResolvedPath.kind === 'file'` 原参数委托、解析失败与异常回退、`FileResourceTarget.remote === true` 跳过、无原方法时不安装与卸载还原原方法，运行确认失败

### Implementation for User Story 2

- [X] T007 `[US2]` 在 `packages/practical-tool-bundle/src/client/sidebar-file-tools/dir-resource-open.ts` 补齐远程跳过、解析异常捕获、非目录原参数委托与幂等卸载还原，运行 T006 测试通过

**Checkpoint**: 运行 `pnpm --filter dsh-plugin-practical-tool-bundle full-check`、`pnpm format` 并提交 Phase 3，勾选 `[X]`。

---

## Phase 4: Polish, Docs & Verification

**Purpose**: 同步文档与发布声明，完成质量门禁与隔离真机验证

- [X] T008 [P] 更新 `packages/practical-tool-bundle/README.md`、`packages/practical-tool-bundle/docs/how-it-works.md` 与 `packages/practical-tool-bundle/docs/known-risks.md`，记录目录资源打开规则与宿主契约依赖
- [X] T009 [P] `[Real-Device: DSH]` 在 `packages/practical-tool-bundle/rdt/cases.md` 增加目录路径链接浏览器用例并在 `packages/practical-tool-bundle/rdt/browser-test.ts` 实现发送 `[RDT_DIR_LINK:dir]` 与 `[RDT_DIR_LINK:file]` 模型 Markdown 链接、点击后断言目录浏览 Tab、重复点击唯一性与文件链接回归
- [X] T010 [P] 运行 `pnpm changeset:add -- --pkg dsh-plugin-practical-tool-bundle:patch --summary "点击目录路径链接时在侧栏打开目录浏览"` 生成 `.changeset/*.md`
- [X] T011 运行 `pnpm format`、`pnpm affected -- --base origin/main` 与 `pnpm --filter dsh-plugin-practical-tool-bundle full-check`
- [X] T012 `[Real-Device: DSH]` 运行 `node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json`、`run-test.ts`、`gui-up.ts` 与 `browser-test.ts`，全部通过后保留隔离 GUI 并报告访问 URL 与状态文件

## Dependencies & Execution Order

- Phase 1 提供共享类型与目标解析，Phase 2 与 Phase 3 按故事优先级顺序执行并在各自阶段提交。
- Phase 4 依赖 Phase 2 与 Phase 3 的源码与测试全部通过；T008、T009 与 T010 修改不同文件可并行执行，T011 与 T012 串行验证。
- 每个阶段提交前运行 `pnpm format`，提交内容包含该阶段任务与 `[X]` 勾选。
