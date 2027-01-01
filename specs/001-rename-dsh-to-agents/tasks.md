---
description: "Task list for renaming .dsh/ to .agents/"
---

# Tasks: 将仓库目录 `.dsh/` 重命名为 `.agents/`

**Input**: Design documents from `/specs/001-rename-dsh-to-agents/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

**Organization**: 按基础目录迁移、User Story 1（P1 MVP）、User Story 2（P2）与最终全量验证分阶段组织，每个实施阶段对应一次独立提交。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行执行（涉及不同文件，无前置依赖冲突）
- **[Story]**: 对应用户故事（`US1`、`US2`）

## Phase 1: Foundational（目录迁移）

**Purpose**: 将仓库 `.dsh/` 整体迁至 `.agents/`，作为后续所有脚本、测试与文档变更的阻塞前置。

**⚠️ CRITICAL**: 本阶段完成后再开展各 User Story 任务。

- [X] T001 使用 `git mv .dsh .agents` 将仓库根目录 `.dsh/` 重命名为 `.agents/`，并核对 `.agents/skills/` 下全部 28 个文件与 8 个 CLI 脚本的 Git `100755` 权限位

**Checkpoint**: `.agents/skills/` 就位且 `.dsh/` 已移除。

---

## Phase 2: User Story 1 - 根级配置、技能脚本、包内 `rdt/` 与单测同步 (Priority: P1) 🎯 MVP

**Goal**: 让根级类型检查、受影响包检测、根级单测、技能 CLI 脚本与 6 个包的 `rdt/` 脚本全部基于 `.agents/skills/` 正常编译和运行。

**Independent Test**: 运行 `pnpm check:root` 全部通过，且 `.agents/skills/` 下 8 个 CLI 脚本执行 `--help` 输出 `.agents/skills/` 路径。

### Tests for User Story 1

> **NOTE: 按宪章原则 II 先行编写/更新单元测试，再完成对应实现。**

- [X] T002 [P] [US1] 在 `tests/affected.test.ts` 中新增纯函数单测，验证 `.agents/skills/` 路径变更触发 `runRoot: true`、`allPackages: false`、`packages: []`
- [X] T003 [P] [US1] 更新 `tests/rdt-isolation.test.ts` 导入路径为 `../.agents/skills/real-device-test/scripts/rdt-lib.ts`，保持全部 `~/.dsh` 隔离断言原样
- [X] T004 [P] [US1] 更新 `tests/rdt-mock-directive.test.ts` 导入路径为 `../.agents/skills/real-device-test/scripts/mock-directive.ts`

### Implementation for User Story 1

- [X] T005 [P] [US1] 更新 `tsconfig.scripts.json` 的 `include` 条目，将 `.dsh/skills/*/scripts` 改为 `.agents/skills/*/scripts`
- [X] T006 [P] [US1] 更新 `scripts/affected.ts` 的 `ROOT_TRIGGER_PREFIXES`，将 `.dsh/` 改为 `.agents/`
- [X] T007 [P] [US1] 更新 `.agents/skills/real-device-test/scripts/` 下 `setup-env.ts`（含 `mock-directive.ts` 导入重写字面量与输出提示）、`rdt-lib.ts`、`run-test.ts`、`browser-test.ts`、`gui-up.ts`、`gui-down.ts` 与 `register-workspace.ts` 中的 `.dsh/skills/` 路径，保持 `~/.dsh` 隔离校验原样
- [X] T008 [P] [US1] 更新 `.agents/skills/release/scripts/wait-ci-run.ts` 与 `.agents/skills/release/scripts/wait-npm-version.ts` 中的用法提示路径为 `.agents/skills/release/scripts/`
- [X] T009 [P] [US1] 更新 `packages/better-mcp/rdt/`（`env-config.ts`、`run-test.ts`、`browser-test.ts`、`mock-provider.ts`）与 `packages/lark-bridge/rdt/`（`env-config.ts`、`run-test.ts`、`browser-test.ts`、`mock-provider.ts`）中的 `.dsh/skills/` 导入与提示文案
- [X] T010 [P] [US1] 更新 `packages/meta-tools/rdt/`（`env-config.ts`、`run-test.ts`、`browser-test.ts`）与 `packages/practical-tool-bundle/rdt/`（`env-config.ts`、`run-test.ts`、`browser-test.ts`、`mock-provider.ts`）中的 `.dsh/skills/` 导入与提示文案
- [X] T011 [P] [US1] 更新 `packages/skill-folder/rdt/`（`env-config.ts`、`run-test.ts`、`browser-test.ts`）与 `packages/template/rdt/`（`env-config.ts`、`run-test.ts`、`browser-test.ts`）中的 `.dsh/skills/` 导入与提示文案

**Checkpoint**: 运行 `pnpm check:root` 退出码为 0，US1 独立可用。

---

## Phase 3: User Story 2 - 打包防线与全仓文档同步 (Priority: P2)

**Goal**: 同步全部 6 个包的 `package-pack` 排除目录断言与全仓文档、skill 说明和 Markdown 链接，确保仓库内无失效的 `.dsh/` 目录引用。

**Independent Test**: 6 个包的 `tests/package-pack.test.ts` 全部通过，全仓 `git grep` 仅余宿主机 `~/.dsh` 与 `provider.ts` 宿主优先级注释，文档相对链接全部有效。

### Tests for User Story 2

- [X] T012 [P] [US2] 更新 6 个包的 `tests/package-pack.test.ts`（`packages/better-mcp/tests/package-pack.test.ts`、`packages/lark-bridge/tests/package-pack.test.ts`、`packages/meta-tools/tests/package-pack.test.ts`、`packages/practical-tool-bundle/tests/package-pack.test.ts`、`packages/skill-folder/tests/package-pack.test.ts`、`packages/template/tests/package-pack.test.ts`），将 `FORBIDDEN_PREFIXES` 中的 `'.dsh/'` 改为 `'.agents/'`

### Implementation for User Story 2

- [X] T013 [P] [US2] 更新根级文档与配置注释：`AGENTS.md`、`README.md`、`.specify/worktree-config.yml`、`docs/development.md`、`docs/scripts.md`、`docs/testing.md`，保持 `~/.dsh` 说明原样
- [X] T014 [P] [US2] 更新 `.agents/skills/real-device-test/SKILL.md`、`.agents/skills/real-device-test/references/cases.md`、`.agents/skills/real-device-test/references/pitfalls.md` 与 `.agents/skills/release/SKILL.md` 中的仓库技能路径，保持 `~/.dsh` 说明原样
- [X] T015 [P] [US2] 更新各包 `rdt/` 文档与包文档：`packages/better-mcp/rdt/cases.md`、`packages/lark-bridge/rdt/cases.md`、`packages/lark-bridge/rdt/pitfalls.md`、`packages/practical-tool-bundle/rdt/cases.md`、`packages/practical-tool-bundle/rdt/pitfalls.md`、`packages/skill-folder/rdt/cases.md`、`packages/skill-folder/rdt/pitfalls.md`、`packages/better-mcp/docs/known-risks.md`、`packages/meta-tools/docs/known-risks.md`、`packages/skill-folder/docs/known-risks.md`、`packages/template/docs/known-risks.md` 与 `packages/template/docs/how-it-works.md`（修正 `release/SKILL.md` 链接为 `../../../.agents/skills/release/SKILL.md`），保持 `~/.dsh` 说明原样

**Checkpoint**: 打包防线与全仓文档全部对齐 `.agents/`。

---

## Phase 4: Polish & Final Verification

**Purpose**: 按 `quickstart.md` 执行端到端审计、脚本烟测与全仓质量门禁验证。

- [X] T016 按 `specs/001-rename-dsh-to-agents/quickstart.md` 核对 `.agents/` 文件数量与 8 个 `100755` 权限位、执行全仓 `git grep` 残留 `.dsh` 审计、验证 8 个 CLI 脚本 `--help` 输出、核对更新后的文档相对链接均存在，并运行全仓 `pnpm full-check` 确认退出码为 0

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Foundational)**: 无前置依赖，阻塞 Phase 2 与 Phase 3。
- **Phase 2 (US1)**: 依赖 Phase 1 完成；内部先执行测试任务（T002–T004），再并行执行实现任务（T005–T011）。
- **Phase 3 (US2)**: 依赖 Phase 1 完成，可与 US1 逻辑解耦，按优先级在 US1 后执行；内部 T012–T015 触及不同文件，可并行执行。
- **Phase 4 (Polish)**: 依赖 Phase 2 与 Phase 3 全部完成。

### Parallel Opportunities

- Phase 2 内 `T002`、`T003`、`T004` 互不冲突可并行；`T005`–`T011` 互不冲突可并行。
- Phase 3 内 `T012`、`T013`、`T014`、`T015` 互不冲突可并行。

### Implementation Strategy

- **MVP First**: 完成 Phase 1 + Phase 2 后即达到 MVP，所有脚本、类型检查与根级测试恢复工作。
- **Full Delivery**: 完成 Phase 3 + Phase 4 后通过全仓 `pnpm full-check`，完成完整交付。
