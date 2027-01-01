---
description: "Task list for updating real-device test cases for better-mcp, meta-tools, and template"
---

# Tasks: 更新真机测试用例适配 DSH 0.4.1-alpha.1

**Input**: Design documents from `/specs/003-rdt-cases/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行执行（涉及不同文件且无前置依赖）
- **[Story]**: 对应 User Story 标识（US1、US2、US3）

---

## Phase 1: User Story 1 - `better-mcp` 隔离真机测试全通 (Priority: P1) 🎯 MVP

**Goal**: 修复 `dsh-plugin-better-mcp` 后端 B5 与浏览器 C3 真机用例，使全部后端（6/6）与浏览器（5/5）用例在 `dsh 0.4.1-alpha.1` 上全通。

**Independent Test**: 执行 `setup-env.ts --pkg better-mcp`、`run-test.ts`、`gui-up.ts` 与 `browser-test.ts`，均以退出码 0 完成。

- [X] T001 [P] [US1] 更新 B5 用例在独立新会话首轮验证 `mcp__demo__ping_mcp` 与未注册工具 `missing_tool` 混合调用时的原子拦截 in packages/better-mcp/rdt/run-test.ts
- [X] T002 [P] [US1] 配置隔离环境 `agent-preset-registry` 启用 `standard` 默认预设使 C3 对话直接暴露 `mcp_manage` 与 MCP 工具 in packages/better-mcp/rdt/env-config.ts
- [X] T003 [US1] 对 `packages/better-mcp` 执行 `full-check` 与隔离真机后端/浏览器全量验证，确认 6/6 与 5/5 全通 in packages/better-mcp/rdt/run-test.ts and packages/better-mcp/rdt/env-config.ts

**Checkpoint**: `better-mcp` 隔离真机端到端全通。

---

## Phase 2: User Story 3 - `meta-tools` 隔离真机测试全覆盖并全通 (Priority: P1)

**Goal**: 替换 `dsh-plugin-meta-tools` 过时的模板真机脚本，完整覆盖插件装载、核心元工具调用、工作区增改删、volatile 开关热重载、严格配置校验、内联控制指令与前端配置页交互。

**Independent Test**: 执行 `setup-env.ts --pkg meta-tools`、`run-test.ts`、`gui-up.ts` 与 `browser-test.ts`，均以退出码 0 完成。

- [X] T004 [P] [US3] 移除未知 `prefix` 配置键，改为合法 `dsh-plugin-meta-tools` 隔离配置行并启用 `standard` 默认预设 in packages/meta-tools/rdt/env-config.ts
- [X] T005 [P] [US3] 重写后端真机驱动（A1 装载一致、B1 默认元工具调用、B2 隔离工作区增改删闭环、B3 volatile 工具开关热重载不重启、B4 严格配置校验与恢复、B5 `MOCK_TEXT`、B6 `MOCK_TOOL` 多工具并行与原子拦截） in packages/meta-tools/rdt/run-test.ts
- [X] T006 [P] [US3] 重写浏览器真机驱动（C1 传统/标准模式调用 `workspace_list` 与工具卡片、C2 插件详情页启用开关、C3 行配置页默认模型/预设选择器与三组 14 个开关渲染、C4 切换 `workspace_list` 开关持久化与还原、C5 控制台与页面零报错） in packages/meta-tools/rdt/browser-test.ts
- [X] T007 [US3] 对 `packages/meta-tools` 执行 `full-check` 与隔离真机后端/浏览器全量验证，确认 7/7 与 5/5 全通 in packages/meta-tools/rdt/env-config.ts, packages/meta-tools/rdt/run-test.ts, and packages/meta-tools/rdt/browser-test.ts

**Checkpoint**: `meta-tools` 隔离真机端到端全通。

---

## Phase 3: User Story 2 - `template` 隔离真机测试全通 (Priority: P2)

**Goal**: 更新 `dsh-plugin-template` 浏览器真机脚本以适配 `dsh 0.4.1-alpha.1` 的默认 PTC 模式与新版插件详情页交互。

**Independent Test**: 执行 `setup-env.ts --pkg template`、`run-test.ts`、`gui-up.ts` 与 `browser-test.ts`，后端 8/8 与浏览器 6/6 全通。

- [X] T008 [US2] 配置隔离环境 `agent-preset-registry` 启用 `standard` 默认预设，并适配 0.4.1 插件详情页启用开关与行配置入口（C2、C4、C5） in packages/template/rdt/env-config.ts and packages/template/rdt/browser-test.ts
- [X] T009 [US2] 对 `packages/template` 执行 `full-check` 与隔离真机后端/浏览器全量验证，确认 8/8 与 6/6 全通 in packages/template/rdt/env-config.ts and packages/template/rdt/browser-test.ts

**Checkpoint**: `template` 隔离真机端到端全通。

---

## Phase 4: Polish & Cross-Cutting Verification

**Purpose**: 运行根级质量门禁与受影响包完整检查，确认零回归并保留最终隔离 GUI 供用户审查。

- [X] T010 运行 `pnpm check:root` 及三个受影响包的 `full-check`，确认类型检查、Biome Lint、单测与产物检查全通 in package.json and tsconfig.scripts.json
- [X] T011 按 `specs/003-rdt-cases/quickstart.md` 核对三个受影响包的隔离真机结果与运行中的隔离 GUI 状态，整理最终验收信息 in specs/003-rdt-cases/quickstart.md

---

## Phase 5: User Story 4 (I-001) - 通用库核心原语扩展与单测覆盖 (Priority: P1)

**Goal**: 在 `.agents/skills/real-device-test/scripts/` 中补齐单 turn 多 step、单 step 并行多工具、指定预设会话创建、通用环境预设配置与通用浏览器操作库，并通过根级单测验证全部边界。

**Independent Test**: 运行 `pnpm check:root` 全部通过（含新增多 step / 构造器 / 预设补丁单测）。

### Tests for Phase 5

- [X] T012 [P] [US4] 在根单测中补充 `MOCK_STEP` 连续多步、单步多工具并行、动态 `tools` 可见性推进、`MOCK_ERROR`、`formatMock*` 往返与 Turn 边界切分用例 in tests/rdt-mock-directive.test.ts
- [X] T013 [P] [US4] 在根单测中补充 `buildPresetRegistryPatchLines` 预设补丁生成边界用例 in tests/rdt-isolation.test.ts

### Implementation for Phase 5

- [X] T014 [P] [US4] 扩展 `mock-directive.ts` 与 `mock-provider.ts` 支持 `MOCK_STEP` 多步、`MOCK_ERROR`、Turn 边界切分与 `formatMock*` 构造器 in .agents/skills/real-device-test/scripts/mock-directive.ts and .agents/skills/real-device-test/scripts/mock-provider.ts
- [X] T015 [P] [US4] 扩展 `plugin-ops.ts` 与 `setup-env.ts` 支持 `defaultPreset` / `legacyPresetsEnabled` 统一生成 `agent-preset-registry` 隔离补丁 in .agents/skills/real-device-test/scripts/plugin-ops.ts and .agents/skills/real-device-test/scripts/setup-env.ts
- [X] T016 [P] [US4] 升级 `session-ops.ts` 支持 0.4.1 `agentPresets` 挂载指定预设会话、`runToolTurn`、`runStepsTurn`、`parseRdtCliArgs` 与 `createRdtTestRunner` in .agents/skills/real-device-test/scripts/session-ops.ts
- [X] T017 [P] [US4] 新增 `browser-ops.ts` 封装通用 Playwright 启停、弹窗/工作区/预设切换、0.4.1 插件详情页与配置页打开、工具卡片展开及结果落盘 in .agents/skills/real-device-test/scripts/browser-ops.ts
- [X] T018 [US4] 更新 `SKILL.md` 记录通用库模块、`defaultPreset` 与 `MOCK_STEP` / `MOCK_ERROR` 指令说明 in .agents/skills/real-device-test/SKILL.md

**Checkpoint**: 通用库升级完成，`pnpm check:root` 全通。

---

## Phase 6: User Story 4 (I-001) - 各包真机脚本收口至通用库并回归验证 (Priority: P1)

**Goal**: 让 `better-mcp`（删除冗余 `mock-provider.ts`）、`meta-tools`、`template`、`skill-folder` 与 `practical-tool-bundle` 复用新通用库能力，全部真机端到端回归通过。

**Independent Test**: 逐包运行隔离真机后端与浏览器测试，全部退出码为 0。

- [ ] T019 [P] [US4] 迁移 `better-mcp` 至通用 `mock-provider.ts`（删除包内 `mock-provider.ts`）、`defaultPreset`、`session-ops.ts`（`runStepsTurn`/`runToolTurn`）与 `browser-ops.ts` in packages/better-mcp/rdt/env-config.ts, packages/better-mcp/rdt/run-test.ts, packages/better-mcp/rdt/browser-test.ts, and packages/better-mcp/rdt/mock-provider.ts
- [ ] T020 [P] [US4] 迁移 `meta-tools` 至通用 `defaultPreset`、`session-ops.ts` 与 `browser-ops.ts` in packages/meta-tools/rdt/env-config.ts, packages/meta-tools/rdt/run-test.ts, and packages/meta-tools/rdt/browser-test.ts
- [ ] T021 [P] [US4] 迁移 `template` 至通用 `defaultPreset`、`session-ops.ts` 与 `browser-ops.ts` in packages/template/rdt/env-config.ts, packages/template/rdt/run-test.ts, and packages/template/rdt/browser-test.ts
- [ ] T022 [P] [US4] 更新 `skill-folder` 后端脚本复用 `session-ops.ts` 的 `createSession({ preset: 'standard' })`，并更新 `practical-tool-bundle` 使用 `defaultPreset` 及支持通用多步指令与 `finish-error` 计划 in packages/skill-folder/rdt/run-test.ts, packages/practical-tool-bundle/rdt/env-config.ts, and packages/practical-tool-bundle/rdt/mock-provider.ts
- [ ] T023 [US4] 执行全仓 `pnpm full-check` 及受改造包的隔离真机全量回归（验证指定预设会话、单 step 并行多工具与单 turn 多 step 端到端全通），更新 `issues.md` 状态为 `Resolved` in specs/003-rdt-cases/issues.md

**Checkpoint**: 全部包基于新通用库全量通过隔离真机测试，保留隔离 GUI 供用户审查。

---

## Dependencies & Execution Order

- **Phase 1（US1 `better-mcp`）**、**Phase 2（US3 `meta-tools`）**、**Phase 3（US2 `template`）** 彼此修改不同包的 `rdt/` 目录，无文件冲突，可独立实施并逐阶段验证与提交。
- **Phase 4（Polish）** 依赖 Phase 1–3 全部完成，统一执行根级与包级质量门禁。
- **MVP Scope**: Phase 1（US1）+ Phase 2（US3）优先恢复两个对外发布核心包的真机回归门禁，Phase 3（US2）随后补齐模板参考包。
