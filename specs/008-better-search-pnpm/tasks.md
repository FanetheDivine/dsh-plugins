---
description: "Task list for better-search explicit path ignore relaxation and symlink discovery"
---

# Tasks: 更好的 grep & glob 显式路径搜索增强

**Input**: Design documents from `specs/008-better-search-pnpm/`
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行执行（不同文件、无前置冲突）
- **[Story]**: 所属 User Story（`US1`、`US2`、`US3`）

---

## Phase 1: User Story 1 - 显式搜索被祖先规则忽略的目录时不被外部 `.gitignore` 屏蔽 (Priority: P1) 🎯 MVP

**Goal**: 当 `grep` 显式传入被祖先忽略规则排除或跨仓库软链的 `path` 时自动传入 `--no-ignore-parent`，同时保持缺省 `path`、常规受追踪目录及目标目录内部自身 `.gitignore` 的既有行为。

**Independent Test**: 运行 `pnpm --filter dsh-plugin-practical-tool-bundle test:code -- tests/better-search.test.ts`，验证 `ignore.ts` 全部边界条件与 `grep` argv 注入逻辑。

### Tests for User Story 1

- [X] T001 [US1] 在 `packages/practical-tool-bundle/tests/better-search.test.ts` 新增 `shouldDisableParentIgnore`、`loadDirectoryIgnoreRules` 与 `grep` 显式 `path` 注入 `--no-ignore-parent` 的函数边界单测（覆盖常规目录、`.gitignore` 排除目录及子目录、否定规则、`.git/info/exclude`、git worktree `.git` 文件、非 Git 目录 `.ignore`/`.rgignore`、跨仓库软链与单文件 `path`）

### Implementation for User Story 1

- [X] T002 [US1] 在 `packages/practical-tool-bundle/src/better-search/ignore.ts` 实现 `shouldDisableParentIgnore` 与 `loadDirectoryIgnoreRules`，复用 `packages/practical-tool-bundle/src/sidebar-file-tools/dir-search.ts` 的 `parseGitignoreFile` 与 `matchGitignoreRules`
- [X] T003 [US1] 在 `packages/practical-tool-bundle/src/better-search/tools.ts` 接入 `shouldDisableParentIgnore`，在显式 `path` 指向目录且需屏蔽祖先忽略时于 `--` 前插入 `--no-ignore-parent`

**Checkpoint**: User Story 1 独立可测且通过。

---

## Phase 2: User Story 2 - 显式指定 `path` 时自动搜索目录内的符号链接与联接点子目录 (Priority: P1)

**Goal**: 当 `glob` 或 `grep` 显式传入指向目录的 `path` 时，通用发现该目录内的有效符号链接/联接点子目录（不硬编码目录名），防护循环软链、悬空软链、同可见度内部互链膨胀与超长命令行，并按逻辑路径还原返回结果。

**Independent Test**: 运行 `pnpm --filter dsh-plugin-practical-tool-bundle test:code -- tests/better-search.test.ts`，验证 `symlinks.ts` 全部拓扑边界与分批合并结果。

### Tests for User Story 2

- [X] T004 [US2] 在 `packages/practical-tool-bundle/tests/better-search.test.ts` 新增 `discoverSymlinkSubdirs`、`batchSearchTargets` 与显式 `path` 下 `glob`/`grep` 搜索软链子目录的边界单测（覆盖直接软链、分组软链、嵌套软链、可见入口指向隐藏存储、同可见度内部互链去重、pattern 前缀命中内部软链、循环软链、悬空软链与软链文件跳过、`grep` 尊重生效忽略规则、扫描预算与分批执行合并、缺省 `path` 不展开）

### Implementation for User Story 2

- [X] T005 [US2] 在 `packages/practical-tool-bundle/src/better-search/symlinks.ts` 实现两级优先有界 BFS `discoverSymlinkSubdirs`、循环/悬空/内部互链去重与 `batchSearchTargets`
- [X] T006 [US2] 在 `packages/practical-tool-bundle/src/better-search/tools.ts` 接入 `discoverSymlinkSubdirs` 与 `batchSearchTargets`，为显式 `path` 目录搜索构造分批 ripgrep 参数、合并去重结果并保持逻辑路径还原与 `partialDiagnostics` 语义

**Checkpoint**: User Stories 1 与 2 均独立可用且全部单测通过。

---

## Phase 3: User Story 3 - 工具描述、空结果提示与文档同步 (Priority: P2)

**Goal**: 同步更新工具描述、空结果提示与包文档，使文案与新行为一致，保持工具 Schema 字段与影子引用稳定不变。

**Independent Test**: 运行 `pnpm --filter dsh-plugin-practical-tool-bundle check`，确认单测、类型检查与 lint 全部通过。

### Tests for User Story 3

- [X] T007 [US3] 在 `packages/practical-tool-bundle/tests/better-search.test.ts` 补充显式 `path` 与缺省 `path` 空结果提示区分以及工具影子引用稳定验证

### Implementation for User Story 3

- [X] T008 [US3] 在 `packages/practical-tool-bundle/src/better-search/tools.ts` 更新 `PATH_BASE`、`TOOL_TEXT` 与 `emptyResultText`，准确反映显式 `path` 下的软链与祖先忽略放宽规则
- [X] T009 [P] [US3] 在 `packages/practical-tool-bundle/docs/how-it-works.md` 更新「更好的 grep & glob」工作机制说明
- [X] T010 [P] [US3] 在 `packages/practical-tool-bundle/docs/known-risks.md` 更新「更好的 grep & glob」符号链接与忽略规则边界说明

**Checkpoint**: 全部功能与文档同步完成。

---

## Phase 4: Polish & Cross-Cutting Verification

**Purpose**: 扩展隔离真机验证并执行受影响包全量门禁。

- [X] T011 在 `packages/practical-tool-bundle/rdt/browser-test.ts` 与 `packages/practical-tool-bundle/rdt/cases.md` 扩展 E10 与 E12 用例，覆盖 pnpm 风格软链目录（`node_modules`、`node_modules/@scope`、`node_modules/.pnpm`）及非 `node_modules` 软链与被忽略目录的真实宿主 ripgrep 搜索
- [X] T012 运行 `pnpm --filter dsh-plugin-practical-tool-bundle full-check`，确认类型检查、Biome lint、`test:code`、压缩构建与 `test:dist` 全部通过（退出码 0）
- [X] T013 按 `specs/008-better-search-pnpm/quickstart.md` 运行 `packages/practical-tool-bundle` 隔离真机测试，验证 E1、E9、E10、E11、E12 全部通过且浏览器控制台零报错

---

## Dependencies & Execution Order

- **Phase 1 (US1)**：无前置依赖，完成后即构成 MVP（独立修复祖先 `.gitignore` 继承问题）。
- **Phase 2 (US2)**：依赖 Phase 1 提供的 `loadDirectoryIgnoreRules`（供 `grep` 在 BFS 中遵守生效忽略规则）。
- **Phase 3 (US3)**：依赖 Phase 1 与 Phase 2 的行为定型；其中 `T009` 与 `T010` 改动不同文档文件可并行执行。
- **Phase 4 (Polish)**：依赖 Phase 1–3 全部完成；`T011` → `T012` → `T013` 顺序执行，确保真机测试基于最新构建产物运行。

---

## Phase 5: Convergence

- [X] T014 扩展 `packages/practical-tool-bundle/rdt/browser-test.ts` 的 E12 展示会话（并同步补充 E10 与 `packages/practical-tool-bundle/rdt/cases.md`），增加 `glob` 与 `grep` 成功搜索符号链接目录（`node_modules` 与非 `node_modules` 的 `libs`）以及被 `.gitignore` 忽略目录（`vendor/third-party`）的调用与断言 per `specs/008-better-search-pnpm/issues.md#I-001` (partial)
- [X] T015 重新运行 `pnpm --filter dsh-plugin-practical-tool-bundle full-check` 与隔离真机浏览器测试（复用运行中的隔离 GUI），确认 E10 与 E12 全部断言通过且侧栏展示会话包含新增工具调用示例 per `specs/008-better-search-pnpm/issues.md#I-001` (partial)
