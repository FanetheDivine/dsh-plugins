# Tasks: 有消息会话的发送按钮改为继续按钮

**Input**: Design documents from `/specs/003-continue-send-button/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: 可并行，且只触碰不同文件
- **[Story]**: 所属用户故事 `[US1]`、`[US2]`、`[US3]`
- 验证任务标注 `[Unit: Function I/O]` 或 `[Real-Device: DSH]`
- 每个测试任务先于对应实现任务

## Phase 1: Setup & Foundational

**Purpose**: 建立「体验优化」新开关、行状态与前端字典基础

- [X] T001 `[Unit: Function I/O]` 在 `packages/practical-tool-bundle/tests/experience-optimization.test.ts`、`packages/practical-tool-bundle/tests/client-experience-optimization.test.ts`、`packages/practical-tool-bundle/tests/row-status.test.ts` 增加 `continueSession` 默认开启、Volatile 解包、面板差异写入与状态路由断言，确认测试先失败
- [X] T002 在 `packages/practical-tool-bundle/src/experience-optimization/index.ts` 增加 `continueSession` 配置字段、schema 与规范化
- [X] T003 `[P]` 在 `packages/practical-tool-bundle/src/rows.ts` 与 `packages/practical-tool-bundle/src/row-status.ts` 增加 `continueSession` 状态字段
- [X] T004 `[P]` 在 `packages/practical-tool-bundle/src/client/experience-optimization.tsx` 增加第八个开关，并在 `packages/practical-tool-bundle/src/client/locales.ts` 补齐中英文文案与摘要

**Checkpoint**: 提交 Phase 1 产物并勾选任务。

---

## Phase 2: User Story 1 - 有消息空闲会话显示继续按钮 (Priority: P1)

**Goal**: 通过可逆槽位包装把宿主空闲禁用发送按钮变为继续三角
**Independent Test**: 单测事件判定与槽位还原；前端分包构建后存在 `client.continue-session.js`

- [X] T005 [US1] `[Unit: Function I/O]` 在 `packages/practical-tool-bundle/tests/continue-session.test.ts` 增加有消息判定、最后输出 text 判定、槽位条目定位包装与可逆还原测试，确认测试先失败
- [X] T006 [US1] 实现 `packages/practical-tool-bundle/src/client/continue-session.tsx` 的事件窗口分析、`conversation.composer.bar` 条目包装与 `useProjection` 合成
- [X] T007 [US1] `[P]` 在 `packages/practical-tool-bundle/src/client/status.ts` 注册 `continueSession` 分包加载，并在 `packages/practical-tool-bundle/tsdown.config.ts` 增加 `client.continue-session.js` 构建项

**Checkpoint**: 运行包级 `check`，提交 Phase 2 产物并勾选任务。

---

## Phase 3: User Story 2 - 按最后模型输出选择继续方式 (Priority: P1)

**Goal**: 点击继续三角时正确发送「继续」用户消息或提交空继续请求
**Independent Test**: 用假会话与假事件源断言三类动作、宿主错误继续复用与在途防重

- [X] T008 [US2] `[Unit: Function I/O]` 在 `packages/practical-tool-bundle/tests/continue-session.test.ts` 增加最后输出为 text 发送「继续」、非 text 提交空请求、真实失败序号调用宿主 `retry` 与重复点击防重测试，确认测试先失败
- [X] T009 [US2] 在 `packages/practical-tool-bundle/src/client/continue-session.tsx` 实现继续动作选择、公开 `Session.prompt` 调用、宿主 `retry` 复用与在途防重

**Checkpoint**: 运行包级 `check`，提交 Phase 3 产物并勾选任务。

---

## Phase 4: User Story 3 - 开关与启停可控 (Priority: P2)

**Goal**: 分包按键挂载与卸载，关闭开关或停用行后恢复宿主原生输入框
**Independent Test**: 客户端状态轮询测试验证新键加载与卸载；槽位测试验证还原描述符

- [X] T010 [US3] `[Unit: Function I/O]` 在 `packages/practical-tool-bundle/tests/client-status.test.ts` 增加 `continueSession` 键按需加载与禁用卸载测试，在 `packages/practical-tool-bundle/tests/continue-session.test.ts` 补齐包装卸载后条目还原与重复安装保护测试，确认测试先失败
- [X] T011 [US3] 修正 `packages/practical-tool-bundle/src/client/continue-session.tsx` 与 `packages/practical-tool-bundle/src/client/status.ts` 的卸载、刷新与重复安装边界

**Checkpoint**: 运行包级 `full-check`，提交 Phase 4 产物并勾选任务。

---

## Phase 5: Polish & Verification

**Purpose**: 同步文档、真机用例、发布声明并完成门禁

- [X] T012 `[P]` 更新 `packages/practical-tool-bundle/README.md`、`packages/practical-tool-bundle/docs/how-it-works.md` 与 `packages/practical-tool-bundle/docs/known-risks.md`，记录继续按钮行为、分包、宿主继续路由与宿主漂移风险
- [X] T013 `[Real-Device: DSH]` 更新 `packages/practical-tool-bundle/rdt/mock-provider.ts`、`packages/practical-tool-bundle/rdt/browser-test.ts` 与 `packages/practical-tool-bundle/rdt/cases.md`，新增继续按钮真机场景并同步 A3 与 E4 断言
- [X] T014 运行 `node scripts/add-changeset.ts --pkg dsh-plugin-practical-tool-bundle:minor --summary "会话空闲时发送按钮支持一键继续"` 生成 `.changeset/` 声明
- [X] T017 [US2] `[Unit: Function I/O]` 在 `packages/practical-tool-bundle/tests/continue-session-route.test.ts` 与 `packages/practical-tool-bundle/tests/continue-session.test.ts` 增加宿主继续路由与前端空继续请求测试，确认测试先失败
- [X] T018 [US2] 实现 `packages/practical-tool-bundle/src/continue-session/index.ts` 宿主继续路由，前端非 text 合成状态改调该路由，并在「体验优化」行挂载为子插件
- [X] T015 运行 `pnpm format` 与 `pnpm --filter dsh-plugin-practical-tool-bundle full-check`，修复全部失败
- [X] T016 `[Real-Device: DSH]` 运行 `node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json` 并执行隔离真机套件，保留 GUI 供验收

## Phase 6: Acceptance Adjustment - Continue Message Wording

**Purpose**: 简化开关说明并调整文本继续消息

- [X] T019 `[Unit: Function I/O]` 删除「体验优化」开关说明中的继续方式描述，将文本继续消息改为 `continue your work`，同步单测、文档与发布声明
- [X] T020 `[Real-Device: DSH]` 更新真机用例断言并重跑包级 `full-check` 与隔离真机套件

## Phase 7: Acceptance Adjustment - Final Continue Prompt

**Purpose**: 将文本继续消息精简为 `continue`

- [X] T021 将文本继续消息改为 `continue`，同步单测、文档与发布声明
- [X] T022 `[Real-Device: DSH]` 更新真机断言并重跑包级 `full-check` 与隔离真机套件

## Dependencies & Execution Order

- Phase 1 的配置与状态键是 Phase 2 与 Phase 4 的前置。
- Phase 2 的槽位包装是 Phase 3 点击动作的载体。
- Phase 4 依赖 Phase 2 的前端分包入口存在。
- Phase 5 依赖前四阶段全部实现与测试通过。
- 每阶段结束后运行 `pnpm format` 并单独提交，提交包含对应任务勾选。
