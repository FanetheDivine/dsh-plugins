---
description: "Task list for real-device-test skill delivery, GUI reuse, mock HMR, and background browser-test"
---

# Tasks: 实机测试 Skill 交付、复用与后台测试优化

**Input**: Design documents from `/specs/005-rdt-skill-workflow/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`, `[US4]`) inside User Story phases only
- Tag verification tasks with `[Unit: Function I/O]` or `[Real-Device: DSH]` when applicable

## Phase 1: User Story 3 - Mock 模型独立热重载与状态扩展 (Priority: P1)

**Goal**: 将隔离 mock 文件独立至 `<profileDir>/rdt-mock/` 并纳入 `hmr.config.root`，新增 `sync-mock.ts` 仅热重载 `rdt-mock` 而不重启 GUI。
**Independent Test**: `[Unit: Function I/O]` 校验路径、导入改写、缺文件报错与 `cordis.patch.yml` 的 `hmr` 根目录输出；`[Real-Device: DSH]` 验证 `sync-mock.ts` 不改变 GUI PID 与 `guiUrl`。

### Tests for User Story 3

> **Write tests FIRST and verify they FAIL before implementation (Constitution Principle II)**

- [X] T001 [US3] `[Unit: Function I/O]` 在 `tests/rdt-isolation.test.ts` 补充 `resolveMockPluginPaths`、`syncMockFiles`（含相对导入改写与缺文件报错）及 `writeIsolationCordisPatch`（`rdt-mock` 入口路径与 `hmr.config.root` 自动包含并去重）单元测试

### Implementation for User Story 3

- [X] T002 [P] [US3] 在 `.agents/skills/real-device-test/scripts/rdt-lib.ts` 为 `RealDeviceTestState` 增加可选 `mockProviderSrc` 与 `mockDirectiveSrc` 字段
- [X] T003 [US3] 在 `.agents/skills/real-device-test/scripts/plugin-ops.ts` 实现 `resolveMockPluginPaths` 与 `syncMockFiles`，并更新 `writeIsolationCordisPatch` 将 `rdt-mock` 指向 `<profileDir>/rdt-mock/mock-provider.ts` 且自动将 `<profileDir>/rdt-mock` 加入 `hmr.config.root`
- [X] T004 [US3] 在 `.agents/skills/real-device-test/scripts/setup-env.ts` 改用 `syncMockFiles` 写入 `<profileDir>/rdt-mock/`，并在 `rdt-state.json` 持久化 `mockProviderSrc` 与 `mockDirectiveSrc`
- [X] T005 [US3] 新增 `.agents/skills/real-device-test/scripts/sync-mock.ts`（含 `#!/usr/bin/env node`、LF、`100755`、`--help`），按 `--profile` / `--state` 同步最新 mock 文件触发 HMR 仅热重载 `rdt-mock` 并输出当前 `guiPid` / `guiUrl`

**Checkpoint**: 运行 `pnpm test:root`、`pnpm format`，以 `[X]` 勾选提交 Phase 1。

---

## Phase 2: User Story 1 & 2 - 改造 Spec 2 (`C9`) 与 Spec 3 (`E17`) 现有用例 (Priority: P1)

**Goal**: 彻底消除 `C9` 与 `E17` 的包专属触发标记，改用纯通用 `MOCK_*` 内联指令构造；保留 `C9` 验证会话在 GUI 侧栏；在 `E17` 使用 15 秒等待命令执行中止验证并在报告中输出验证会话与 15 秒命令。
**Independent Test**: `[Real-Device: DSH]` 运行 `packages/practical-tool-bundle/rdt/browser-test.ts` 验证 `C9`、`E17` 与 `C4` 全通，且侧栏保留 `C9` 会话。

### Implementation for User Story 1 & 2

- [X] T006 [US1] 在 `packages/practical-tool-bundle/rdt/mock-provider.ts` 移除 `[RDT_DIR_LINK]`（`dir-link.json`）与 `[RDT_WAIT_ABORT]`（`wait-abort.ready`、`waitForAbort`）包专属触发标记
- [X] T007 [US1] 在 `packages/practical-tool-bundle/rdt/browser-test.ts` 改造 `C9`（改用 `formatMockText`、移至 `B10`/`E12` 之后以保留侧栏验证会话并写入 `report.md`）与 `E17`（改用 15 秒等待 `formatMockToolCall` 中止验证与 `formatMockTurn` 报错继续验证，并在 `report.md` 输出 15 秒命令），同时确保 `C4` 覆盖全部界面用例之后
- [X] T008 [P] [US2] 同步更新 `packages/practical-tool-bundle/rdt/cases.md`，移除 `[RDT_DIR_LINK]` 与 `[RDT_WAIT_ABORT]` 说明并更新 `C9`、`E17` 描述

**Checkpoint**: 运行 `pnpm check:root`、`pnpm --filter dsh-plugin-practical-tool-bundle check`、`pnpm format`，以 `[X]` 勾选提交 Phase 2。

---

## Phase 3: User Story 1–4 - 更新 `real-device-test` Skill 与参考文档 (Priority: P1)

**Goal**: 置顶「复用 GUI 与热更新」硬约束与改动对照表，明确通用内联构造原则、两类人工审查交付要求与阶段 3 后台运行 `browser-test` 立即交付 URL 流程。
**Independent Test**: `tests/package-agents-docs.test.ts` 与人工核对覆盖全部 4 项规范要求。

### Implementation for User Story 1–4

- [X] T009 [P] [US3] 更新 `.agents/skills/real-device-test/SKILL.md`：置顶复用 GUI 与热更新硬约束及改动对照表（含 `sync-mock.ts` 仅热重载 `rdt-mock`）、明确通用内联指令构造原则（禁用包专属触发标记）、将阶段 3 改为后台启动 `browser-test.ts` 并立即交付 `guiUrl` 及人工验证指引（静态会话 + 15 秒等待中断命令）
- [X] T010 [P] [US1] 更新 `.agents/skills/real-device-test/references/cases.md`：统一通用内联指令构造规范并扩展「人工审查」报告模板，增加验证会话与 15 秒中断等待命令条目
- [X] T011 [P] [US3] 更新 `.agents/skills/real-device-test/references/pitfalls.md`：将修改 mock 的排障处理更新为 `sync-mock.ts --profile <PROFILE>` 独立热重载 `rdt-mock`

**Checkpoint**: 运行 `pnpm test:root`、`pnpm format`，以 `[X]` 勾选提交 Phase 3。

---

## Phase 4: Polish & Final Verification

**Purpose**: 全仓质量门禁与真实隔离 DSH 端到端验证。

- [ ] T012 运行全仓 `pnpm full-check` 校验类型检查、Biome、全部根级单测与各插件包构建及打包检查（Constitution Principle IV）
- [ ] T013 `[Real-Device: DSH]` 对 `practical-tool-bundle` 执行四重隔离真机测试（`setup-env.ts` -> `run-test.ts` -> `gui-up.ts` -> `sync-mock.ts` 热重载验证 -> 后台启动 `browser-test.ts` 验证 `C9`/`E17` 与全量用例），保持隔离 GUI 运行并向用户交付 `guiUrl`、`C9` 验证会话、15 秒中断命令与清理命令

## Dependencies & Execution Order

- Phase 1（T001 -> T002–T005）完成后提交；Phase 2（T006–T008）依赖共享脚本与内联构造能力；Phase 3（T009–T011）可并行编写文档；Phase 4（T012–T013）在全部代码与文档完成后执行。
- 每个阶段结束后 MUST 执行 `pnpm format` 并带 `[X]` 勾选提交一个 commit。
