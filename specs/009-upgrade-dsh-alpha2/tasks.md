---
description: "升级 DSH 版本到 0.4.1-alpha.2 的可执行任务清单"
---

# Tasks: 升级 DSH 版本到 0.4.1-alpha.2

**Input**: Design documents from `specs/009-upgrade-dsh-alpha2/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`) inside User Story phases only
- Tag verification tasks with `[Unit: Function I/O]` or `[Real-Device: DSH]` when applicable
- Include exact repository-relative file paths (`packages/<pkg>/...` or root paths)

## Phase 1: User Story 1 - 全仓依赖与锁文件统一升级到 DSH 0.4.1-alpha.2 (Priority: P1)

**Goal**: 将全仓 `catalog:`、`minimumReleaseAgeExclude`、`peerDependencies` 与 `pnpm-lock.yaml` 统一升级至 `0.4.1-alpha.2` 配套版本矩阵。
**Independent Test**: `pnpm peers check`、`pnpm dedupe --check` 与 `pnpm test:root` 全部通过（`[Unit: Function I/O]`）。

- [X] T001 [US1] 更新根 `pnpm-workspace.yaml` 的 `catalog:` 与 `packages/practical-tool-bundle/package.json` 的 `peerDependencies` 至 `0.4.1-alpha.2` 配套版本矩阵（FR-001、FR-003）
- [X] T002 [US1] 运行 `pnpm install` 刷新 `pnpm-lock.yaml`，并按解析出的全部 `@deepseek-ai/*` 精确版本同步更新 `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 且清除旧版本残留（FR-002）
- [X] T003 [US1] `[Unit: Function I/O]` 运行 `pnpm peers check`、`pnpm dedupe --check` 与 `pnpm test:root` 验证依赖一致性与 `tests/dependency-versions.test.ts` 通过（SC-001）

**Checkpoint**: 运行 `pnpm format`，提交 Phase 1 改动及对应 `[X]` 勾选。

---

## Phase 2: User Story 2 - 迁移目标版本废弃 API 与对齐宿主平台模块表 (Priority: P1)

**Goal**: 完成 `v0.4.1-alpha.1` → `v0.4.1-alpha.2` 废弃 API 迁移，并将 6 个插件包的浏览器 `PLATFORM_MODULES` 对齐至目标版本宿主冻结模块表。
**Independent Test**: `packages/practical-tool-bundle` 新增 `fiber-settle` 单测通过，全部 6 个包 `check` 与 `test:dist` 通过（`[Unit: Function I/O]`）。

### Tests for User Story 2

> **Write tests FIRST and verify they FAIL before implementation (Constitution Principle II)**

- [X] T004 [P] [US2] `[Unit: Function I/O]` 新增 `packages/practical-tool-bundle/tests/fiber-settle.test.ts`，覆盖 `ACTIVE`、`PENDING`、`FAILED`、`DISPOSED` 与无 `settle` 方法边界并确认实现前失败（FR-004）

### Implementation for User Story 2

- [X] T005 [US2] 新增 `packages/practical-tool-bundle/src/fiber-settle.ts` 实现 `settleFiber`，并在 `packages/practical-tool-bundle/src/widgets/index.ts`、`packages/practical-tool-bundle/src/experience-optimization/index.ts`、`packages/practical-tool-bundle/src/agent-optimization/index.ts` 中替换已弃用的 `entry.fiber.await?.()`（FR-004）
- [X] T006 [P] [US2] 将 `packages/meta-tools/rdt/run-test.ts`、`packages/better-mcp/rdt/run-test.ts`、`packages/template/rdt/run-test.ts` 与 `packages/template/rdt/cases.md` 中的已弃用 `fiber.uid` 迁移为 `fiber.id`（FR-005）
- [X] T007 [P] [US2] 将 `packages/practical-tool-bundle/tsdown.config.ts`、`packages/skill-folder/tsdown.config.ts`、`packages/better-mcp/tsdown.config.ts`、`packages/meta-tools/tsdown.config.ts`、`packages/lark-bridge/tsdown.config.ts`、`packages/template/tsdown.config.ts` 的 `PLATFORM_MODULES` 对齐至 `@deepseek-ai/dsh-client-web@0.4.1-alpha.2` 冻结模块表（FR-006）

**Checkpoint**: 运行 `pnpm --filter dsh-plugin-practical-tool-bundle check` 与全仓构建校验，运行 `pnpm format` 并提交 Phase 2 改动及 `[X]` 勾选。

---

## Phase 3: User Story 3 - 清理过时兼容逻辑与同步事实文档 (Priority: P2)

**Goal**: 移除旧版本前端兼容分支，并同步测试夹具与静态文档为 `0.4.1-alpha.2` 当前事实。
**Independent Test**: `pnpm test:root`（含 `tests/package-agents-docs.test.ts`）与 `practical-tool-bundle`、`lark-bridge` 单测通过（`[Unit: Function I/O]`）。

- [ ] T008 [P] [US3] 清理 `packages/practical-tool-bundle/src/client/sweeper.tsx` 中 `0.2.2` 之前 `snapshot.state === 'ready'` 的兼容判断，并同步核对 `packages/practical-tool-bundle/tests/sweeper-client.test.ts`（FR-007）
- [ ] T009 [P] [US3] 对齐 `packages/lark-bridge/tests/support/standard-preset.yml` 至 `node_modules/@deepseek-ai/dsh-web-app/presets/standard.patch.yml`（FR-008）
- [ ] T010 [P] [US3] 更新 `packages/practical-tool-bundle/docs/known-risks.md`，移除已删除的 `cordis` 预设与内置 `text` 渲染器描述，并补充清理会话保留批量目录扫描删除的性能原因（FR-007、FR-008）

**Checkpoint**: 运行 `pnpm format`，提交 Phase 3 改动及 `[X]` 勾选。

---

## Phase 4: Polish, Cross-Package & Verification

**Purpose**: 同步公开包待发布 `CHANGELOG.md`、执行全仓质量门禁并明确隔离真机测试要求。

- [ ] T011 [P] 更新 5 个公开包的 `CHANGELOG.md` 待发布条目：`packages/practical-tool-bundle/CHANGELOG.md`、`packages/skill-folder/CHANGELOG.md`、`packages/better-mcp/CHANGELOG.md`、`packages/meta-tools/CHANGELOG.md`、`packages/lark-bridge/CHANGELOG.md`（FR-009）
- [ ] T012 `[Unit: Function I/O]` 运行 `pnpm peers check`、`pnpm dedupe --check`、`pnpm full-check` 与 `pnpm format`，确认全仓 7 个 workspace 项目的类型检查、Biome、单测、压缩构建与 `test:dist` 全部通过（SC-001、SC-002、SC-003）
- [ ] T013 `[Real-Device: DSH]` 交付汇报中明确提醒用户针对 `@deepseek-ai/dsh@0.4.1-alpha.2` 执行隔离真机测试（`node .agents/skills/real-device-test/scripts/setup-env.ts --pkg <pkg> --json`）并列出重点回归项（SC-004）

**Checkpoint**: 运行 `pnpm format`，提交 Phase 4 改动及 `[X]` 勾选。

## Dependencies & Execution Order

- **Phase 1 (US1)** 是所有后续阶段的前置条件（须先完成依赖与锁文件升级，使类型检查与打包基于 `0.4.1-alpha.2`）。
- **Phase 2 (US2)** 与 **Phase 3 (US3)** 在 Phase 1 完成后可独立验证；Phase 2 内 `T004` 先于 `T005`，`T006`、`T007` 可与 `T004`/`T005` 并行；Phase 3 内 `T008`、`T009`、`T010` 互不冲突可并行。
- **Phase 4** 在 Phase 1–3 全部完成后执行，覆盖根与 6 个包的下游交叉校验（含 `meta-tools` → `lark-bridge`）。
- **MVP Scope**: Phase 1 + Phase 2 即完成 `0.4.1-alpha.2` 升级与核心兼容性迁移；Phase 3 + Phase 4 补齐文档事实与全仓门禁。
- 每个实施阶段完成后 MUST 运行 `pnpm format` 并独立提交一个 commit（含本阶段 `[X]` 勾选）。
