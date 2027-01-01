---
description: "Task list for 010-optimize-github-workflows (GitHub Actions hardening + Changesets adoption)"
---

# Tasks: 优化 GitHub Actions 工作流并全面接入 Changesets

**Input**: Design documents from `specs/010-optimize-github-workflows/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`, `[US4]`) inside User Story phases only
- Tag verification tasks with `[Unit: Function I/O]`
- Every task includes exact repository-relative file paths

## Phase 1: Setup & Foundational

**Purpose**: 引入 `@changesets/cli`、初始化 `.changeset/` 配置并更新根包脚本声明，为后续工作流与发布脚本提供前置底座。

- [X] T001 在 `pnpm-workspace.yaml` 的 `catalog:` 中新增 `@changesets/cli` 并在 `package.json` 的 `devDependencies` 与 `scripts` 中声明 `changeset`、`changeset:add`、`version-packages`、`release:publish`（移除旧 `release`），随后运行 `pnpm install` 更新 `pnpm-lock.yaml`
- [X] T002 [P] 新建 `.changeset/config.json`（`changelog: "@changesets/cli/changelog"`、`access: "public"`、`baseBranch: "main"`、`updateInternalDependencies: "patch"`、`ignore: ["dsh-plugin-template"]`）与 `.changeset/README.md`

**Checkpoint**: 运行 `pnpm changeset status` 验证配置可解析，执行 `pnpm format` 并提交 Phase 1（含 `[X]` 勾选）。

---

## Phase 2: User Story 1 & 2 - CI 工作流加固与受影响范围边界修复 (Priority: P1)

**Goal**: 修复 `scripts/affected.ts` 删包漏检与 `.changeset/` 根级识别、新增共享 `resolvePackageDir` 与 GitHub Step Summary 渲染，并完成 `.github/workflows/ci.yml` 的权限、并发、超时、多事件基线解析与摘要输出加固。
**Independent Test**: 运行 `pnpm test:root` 验证 `tests/affected.test.ts` 全量通过 `[Unit: Function I/O]`，并通过 `node scripts/affected.ts` 命令行演练确认删包触发与 Step Summary 输出。

### Tests for User Story 1 & 2

> **Write tests FIRST and verify they FAIL before implementation (Constitution Principle II)**

- [X] T003 [US2] `[Unit: Function I/O]` 在 `tests/affected.test.ts` 中新增删包目录（`packages/<deleted>/...`）触发全仓校验、`.changeset/` 触发根级校验、`resolvePackageDir` 解析与异常、`parseChangesetFrontmatter` 解析以及 `formatGitHubSummary` 渲染单测

### Implementation for User Story 1 & 2

- [X] T004 [US2] 更新 `scripts/affected.ts`：扩展 `WorkspacePackage` 可选 `version` 字段，新增 `resolvePackageDir`、`parseChangesetFrontmatter`、`readPendingChangesets`、`formatGitHubSummary`，修复未匹配现存包的 `packages/<dir>/` 路径触发 `runRoot: true` + `allPackages: true`，将 `.changeset/` 纳入 `ROOT_TRIGGER_PREFIXES`，并支持 `--summary-file` 与 `--event` CLI 参数
- [X] T005 [US1] 更新 `.github/workflows/ci.yml`：顶层声明 `permissions: contents: read`，配置按事件区分 `cancel-in-progress` 的 `concurrency`，新增 `push`（`branches: [main]`）与 `merge_group` 触发器及对应基线 ref 解析，为全部 4 个 job 配置 `timeout-minutes`，`detect` 输出 `$GITHUB_STEP_SUMMARY`，并移除 `pnpm/action-setup@v4` 硬编码 `version`

**Checkpoint**: 运行 `pnpm check:root`，执行 `pnpm format` 并提交 Phase 2（含 `[X]` 勾选）。

---

## Phase 3: User Story 3 - Changesets 非交互式新增与 OIDC 拓扑批量发布 (Priority: P1)

**Goal**: 提供供 Agent 调用的非交互式 `scripts/add-changeset.ts` 与支持依赖拓扑排序、`publish-guard` 幂等跳过、`pnpm pack` 协议断言、npm OIDC 发布及 `changeset tag` 的 `scripts/changeset-publish.ts`，并将 `.github/workflows/publish.yml` 切换至 `changesets/action@v1` 批量发布流程。
**Independent Test**: 运行 `pnpm test:root` 验证 `tests/release-scripts.test.ts` 全部纯函数与边界用例 `[Unit: Function I/O]`，本地演练 `node scripts/add-changeset.ts` 配合 `pnpm changeset status` 确认联动升版计算正确。

### Tests for User Story 3

> **Write tests FIRST and verify they FAIL before implementation (Constitution Principle II)**

- [X] T006 [US3] `[Unit: Function I/O]` 重构 `tests/release-scripts.test.ts`，覆盖 `scripts/add-changeset.ts`（短名/全名解析、私有包拒绝、非法级别拒绝、重复包冲突、slug 清洗、Markdown 渲染）与 `scripts/changeset-publish.ts`（私有包过滤、Kahn 拓扑排序、`meta-tools` 先于 `lark-bridge`、环检测、公开依赖私有报错、manifest 协议残留拦截、`planPublishTargets` 幂等跳过、npm >= 11.5.1 校验），并保留 `publish-guard` 与 `wait-npm-version` 测试

### Implementation for User Story 3

- [X] T007 [P] [US3] 新建 `scripts/add-changeset.ts`（`#!/usr/bin/env node`、仅依赖 `node:*`、含 `-h`/`--help` 与可执行位），实现 `parsePackageBumpSpec`、`sanitizeChangesetSlug`、`formatChangesetMarkdown`、`buildChangesetPlan` 及非交互写入 `.changeset/<slug>.md`
- [X] T008 [P] [US3] 新建 `scripts/changeset-publish.ts`（`#!/usr/bin/env node`、仅依赖 `node:*`、含 `-h`/`--help`、`--dry-run` 与可执行位），实现 `sortPublishOrder`、`assertResolvedTarballManifest`、`planPublishTargets`、`isSupportedNpmVersion` 及完整拓扑校验、打包、OIDC `npm publish` 与 `pnpm changeset tag` 流程
- [X] T009 [P] [US3] 更新 `scripts/publish-guard.ts` 与 `.agents/skills/release/scripts/wait-npm-version.ts`，将 `resolvePackageDir` 导入源从 `scripts/release-archive.ts` 切换至 `scripts/affected.ts`
- [X] T010 [US3] 更新 `.github/workflows/publish.yml`：保持文件名不变，改由 `push`（`branches: [main]`）与 `workflow_dispatch` 触发，声明 `permissions`（`contents: write`、`pull-requests: write`、`id-token: write`）、串行 `concurrency`（`cancel-in-progress: false`）与 `timeout-minutes: 30`，移除 `pnpm/action-setup@v4` 硬编码 `version`，使用 `changesets/action@v1` 自动维护 `Version Packages` PR 并通过 `pnpm release:publish` 执行批量发布

**Checkpoint**: 运行 `pnpm check:root` 与 `quickstart.md` 步骤 1–4 演练，执行 `pnpm format` 并提交 Phase 3（含 `[X]` 勾选）。

---

## Phase 4: User Story 4 - 清理废弃单包发布脚本并同步文档与 Skill (Priority: P2)

**Goal**: 移除旧 `scripts/release-package.ts`、`scripts/release-archive.ts` 及 6 个子包的废弃 `"release"` script，同步更新 `tests/script-utils.test.ts`、根级文档与交付/发版 skill，消除双轨残留。
**Independent Test**: 运行全仓 `pnpm full-check` 确认类型检查、Biome lint、根级测试（含 `tests/package-agents-docs.test.ts` 链接与层级守护）及 6 个子包 `full-check` 全部通过。

- [X] T011 [US4] 删除废弃的 `scripts/release-package.ts` 与 `scripts/release-archive.ts`，并在 `tests/script-utils.test.ts` 中移除已删 `release-archive` 测试段
- [X] T012 [P] [US4] 移除全部 6 个 `packages/*/package.json`（`better-mcp`、`lark-bridge`、`meta-tools`、`practical-tool-bundle`、`skill-folder`、`template`）中指向 `release-package.ts` 的废弃 `"release"` script
- [X] T013 [P] [US4] 同步更新 `AGENTS.md`、`docs/development.md`、`docs/scripts.md` 与 `docs/testing.md`，反映新的 CI 多事件触发、Step Summary、删包检测与 Changesets 批量发版体系
- [X] T014 [P] [US4] 同步更新 `.agents/skills/release/SKILL.md` 与 `.agents/skills/speckit-worktree-finish/SKILL.md`，将交付与发版流程切换为 `pnpm changeset:add` + `.changeset/*.md` + `Version Packages` PR + `publish.yml`

**Checkpoint**: 执行 `pnpm format` 并提交 Phase 4（含 `[X]` 勾选）。

---

## Phase 5: Polish & Full Verification

**Purpose**: 执行全仓质量门禁与 `quickstart.md` 端到端演练，确认零遗留与零回归。

- [X] T015 按 `specs/010-optimize-github-workflows/quickstart.md` 逐项执行本地演练（含 `pnpm changeset status`、`add-changeset.ts` 临时演练与清理、`affected.ts` 删包与 Step Summary 输出、各新脚本 `--help` 与 Git `100755` 可执行位核对）
- [X] T016 运行 `pnpm affected -- --base origin/main` 与全仓 `pnpm full-check` 验证所有类型检查、Biome lint、根级单测及 6 个插件包构建与进出包测试全部以退出码 0 通过

**Checkpoint**: 确保无残留临时文件，执行 `pnpm format` 并提交 Phase 5（含 `[X]` 勾选）。

## Dependencies & Execution Order

- **Phase 1 -> Phase 2 -> Phase 3 -> Phase 4 -> Phase 5** 依次串行推进；各 Phase 结束后 MUST 运行 `pnpm format` 并独立 commit（含本阶段 `[X]` 勾选）。
- Phase 2 与 Phase 3 内严格先写测试并确认失败后再实施代码（Constitution Principle II）。
- T009 在删除 `scripts/release-archive.ts`（T011）之前完成，保证每阶段提交点仓库始终可编译、可通过测试。
- **MVP Scope**: Phase 1 + Phase 2 + Phase 3 交付完整 CI 加固与 Changesets OIDC 批量发布能力；Phase 4 完成旧路径清理与文档/skill 同步；Phase 5 完成全仓门禁验收。
