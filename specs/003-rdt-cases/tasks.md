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

## Dependencies & Execution Order

- **Phase 1（US1 `better-mcp`）**、**Phase 2（US3 `meta-tools`）**、**Phase 3（US2 `template`）** 彼此修改不同包的 `rdt/` 目录，无文件冲突，可独立实施并逐阶段验证与提交。
- **Phase 4（Polish）** 依赖 Phase 1–3 全部完成，统一执行根级与包级质量门禁。
- **MVP Scope**: Phase 1（US1）+ Phase 2（US3）优先恢复两个对外发布核心包的真机回归门禁，Phase 3（US2）随后补齐模板参考包。
