---
description: "Task list for continue auto scroll"
---

# Tasks: 继续会话后自动滚动到对话底部

**Input**: Design documents from `/specs/011-continue-auto-scroll/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: 可并行，且只触碰不同文件
- **[Story]**: 所属用户故事 `[US1]`
- 验证任务标注 `[Unit: Function I/O]` 或 `[Real-Device: DSH]`
- 每个测试任务先于对应实现任务

## Phase 1: Setup & Foundational

**Purpose**: 先定义本地提交回执与滚动定位的单测契约

- [ ] T001 `[Unit: Function I/O]` 在 `packages/practical-tool-bundle/tests/continue-session.test.ts` 增加文本继续注册并携带 `requestId` 调用 `prompt`、失败释放回执、缺少 `beginSubmission` 回落与 `scrollConversationToBottom` 定位滚动容器的测试，确认测试先失败

**Checkpoint**: 提交 Phase 1 测试产物并勾选任务。

---

## Phase 2: User Story 1 - 继续会话后回到对话底部 (Priority: P1)

**Goal**: 文本继续通过宿主本地提交触发滚动，非文本继续与宿主继续提交后滚动到对话底部并保持跟随
**Independent Test**: 单测验证提交回执与滚动定位；隔离真机在可滚动会话上翻后验证三类继续路径均回到底部

- [ ] T002 [US1] 在 `packages/practical-tool-bundle/src/client/continue-session.tsx` 扩展会话最小接口，文本继续调用 `beginSubmission` 并以 `requestId` 调用 `prompt`，失败时释放回执
- [ ] T003 [US1] 在 `packages/practical-tool-bundle/src/client/continue-session.tsx` 实现 `scrollConversationToBottom`，在非文本空继续与宿主继续路径提交成功后滚动当前会话 `[data-conversation-scroll]` 到底部
- [ ] T004 [US1] `[Unit: Function I/O]` 运行 `pnpm --filter dsh-plugin-practical-tool-bundle test:code`，确认 `packages/practical-tool-bundle/tests/continue-session.test.ts` 全部通过

**Checkpoint**: 运行包级 `full-check`，格式化并提交 Phase 2 产物。

---

## Phase 3: Polish, Cross-Package & Verification

**Purpose**: 同步文档、真机断言、发布声明并完成门禁

- [ ] T005 [P] 更新 `packages/practical-tool-bundle/README.md`、`packages/practical-tool-bundle/docs/how-it-works.md` 与 `packages/practical-tool-bundle/docs/known-risks.md`，记录继续后自动滚动机制与宿主滚动容器依赖
- [ ] T006 [P] `[Real-Device: DSH]` 更新 `packages/practical-tool-bundle/rdt/browser-test.ts` 与 `packages/practical-tool-bundle/rdt/cases.md`，在 E17 增加上翻后文本继续、空继续与报错继续自动滚动到底部并跟随的断言
- [ ] T007 运行 `node scripts/add-changeset.ts --pkg dsh-plugin-practical-tool-bundle:patch --summary "修复继续会话后未自动滚动到对话底部"` 生成发布声明
- [ ] T008 运行 `pnpm format` 与 `pnpm --filter dsh-plugin-practical-tool-bundle full-check`，修复全部失败
- [ ] T009 `[Real-Device: DSH]` 运行 `node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json` 并执行隔离真机套件，保留 GUI 供验收

## Dependencies & Execution Order

- T001 先于 T002 与 T003。
- T002 与 T003 修改同一文件，顺序执行。
- T004 依赖 T002 与 T003。
- Phase 3 的 T005、T006 可并行；T007 与 T008 依赖实现与文档完成。
- T009 依赖 T008 通过。
- 每个 Phase 结束后运行 `pnpm format` 并提交，包含 `[X]` 勾选。
