# Feature Specification: 优化 GitHub Actions 工作流并全面接入 Changesets

**Feature Branch**: `chore/010-optimize-github-workflows`

**Created**: 2027-01-01

**Status**: Confirmed

**Affected Packages**: `root`

**Input**: User description: "优化当前 GitHub Actions 工作流（CI 加固、受影响范围摘要、删包边界修复）并全面引入 Changesets 实现多包版本管理、依赖联动升版与 OIDC 批量发布。"

## Clarifications

### Session 2027-01-01

- Q: `.github/workflows/publish.yml` 应该采用哪种 Changesets 发布触发模式？ → A: Option A — 标准 Changesets Release PR 模式：`publish.yml` 监听 `push` 到 `main`（并支持 `workflow_dispatch`），通过 `changesets/action` 自动维护 `Version Packages` PR，合并后按依赖拓扑顺序批量校验、打包、OIDC 发布并打 tag 与 GitHub Release。
- Q: 原有的单包发布脚本（`scripts/release-package.ts`、`scripts/release-archive.ts`）与 `changelogs/` 归档机制如何处置？ → A: Option A — 全面切换至 Changesets：移除 `scripts/release-package.ts` 与 `scripts/release-archive.ts`（保留并复用 `scripts/publish-guard.ts`），改由 `.changeset/*.md` + `changeset version` 维护各包 `CHANGELOG.md`，并同步更新 `speckit-worktree-finish`、`release` skill 与文档。
- Q: 涉及公开插件包改动的 PR，CI 是否强制要求包含 `.changeset/*.md` 文件？ → A: Option A — 不强制拦截，CI 在 Step Summary 中展示待发布的 changeset 状态，由开发者或交付流程按需添加 `.changeset/*.md`。
- Q: 是否保留 `changeset version` 默认自动生成各包 `CHANGELOG.md` 并附带非交互式 `add-changeset` 辅助脚本供 Agent 调用？ → A: 是 — 保持默认 `"changelog": "@changesets/cli/changelog"`，同时提供非交互式 `scripts/add-changeset.ts`，由 Agent 在交付阶段通过命令行自动生成 `.changeset/*.md`。

## User Scenarios & Testing *(mandatory)*

### User Story 1 - CI 工作流具备完整门禁、资源控制与可观测摘要 (Priority: P1)

维护者提交 PR、合入 `main` 或通过合并队列集成时，CI 工作流以最小权限运行，自动取消同一 PR 上过时的旧运行，防止异常 job 长时间挂起，并在 Actions 页面展示本次受影响包范围与 changeset 状态摘要。

**Why this priority**: CI 是全仓质量门禁，补齐主分支与合并队列覆盖、最小权限与并发/超时保护可直接降低漏检与额度浪费风险。

**Independent Test**: 通过单测验证受影响范围计算与摘要渲染 `[Unit: Function I/O]`，并通过结构校验与静态检查验证 `.github/workflows/ci.yml` 的触发器、权限、并发组、超时与基准 ref 解析逻辑。

**Acceptance Scenarios**:

1. **[Unit: Function I/O]** **Given** PR 触发 `ci.yml` 且连续推送新提交，**When** 新运行启动，**Then** 同一 PR 并发组中未完成的旧运行被自动取消；`push` 到 `main` 与 `merge_group` 的运行不被后续推送中途取消。
2. **[Unit: Function I/O]** **Given** 代码合入 `main` 触发 `push` 事件或合并队列触发 `merge_group` 事件，**When** `detect` job 计算受影响范围，**Then** `push` 事件以推送前提交为基准（基线不可用或为全零 SHA 时回退全仓模式），`merge_group` 事件以合并队列基线提交为基准。
3. **[Unit: Function I/O]** **Given** `detect` job 完成范围计算，**When** 查看该次 workflow 运行页面，**Then** Step Summary 列出触发模式、是否运行 `check-root`、是否全仓校验、受影响包列表及当前 `.changeset/*.md` 状态。
4. **[Unit: Function I/O]** **Given** 任意 CI job 发生挂起，**When** 达到该 job 的 `timeout-minutes` 上限，**Then** GitHub Actions 终止该 job 并标记失败。

---

### User Story 2 - 删除插件包目录时 CI 仍执行有效校验 (Priority: P1)

维护者在 PR 中删除整个 `packages/<dir>/` 目录或变更未知子目录时，受影响包计算脚本识别到目录已脱离现存 workspace 包清单，自动升级为全仓校验。

**Why this priority**: 删除包可能破坏根级测试、文档索引、锁文件或下游引用，静默跳过检查会导致主分支合入损坏状态。

**Independent Test**: 运行 `pnpm test:root` 中的 `tests/affected.test.ts` `[Unit: Function I/O]`，传入已不存在的 `packages/<deleted>/...` 路径验证返回 `runRoot: true` 与 `allPackages: true`。

**Acceptance Scenarios**:

1. **[Unit: Function I/O]** **Given** 变更清单包含 `packages/removed-pkg/package.json` 且 `removed-pkg` 不在当前 workspace 包集合中，**When** 调用 `computeAffected`，**Then** 返回 `runRoot: true`、`allPackages: true` 且 `packages` 包含全部现存 workspace 包。
2. **[Unit: Function I/O]** **Given** 变更清单仅包含现存叶包文件，**When** 调用 `computeAffected`，**Then** 保持仅校验该叶包本身，不触发全仓构建。

---

### User Story 3 - 通过 Changesets 实现多包版本联动与 OIDC 批量发布 (Priority: P1)

维护者在 PR 中添加 `.changeset/*.md` 描述变更并合入 `main` 后，`.github/workflows/publish.yml` 自动维护一条 `Version Packages` PR 汇总所有待发包的版本升级、下游依赖联动升级与 `CHANGELOG.md` 更新；合并该 PR 后，工作流自动按依赖拓扑顺序对未发布版本执行全量校验、`pnpm pack` 协议解析校验与 npm OIDC 发布，并自动创建对应 tag 与 GitHub Release。

**Why this priority**: 解决 5 个公开插件包（含 `lark-bridge -> meta-tools` 内部依赖）的批量发版、版本联动与变更日志自动化问题，同时天然确保仅 `main` 分支合入代码进入 npm。

**Independent Test**: 通过根级单测 `[Unit: Function I/O]` 验证批量发布脚本的拓扑排序（上游包先于下游包、环检测）、私有包过滤、`publish-guard` 跳过已发布版本与打包协议残留检测；本地演练 `pnpm changeset status` 验证 `.changeset/config.json` 配置有效。

**Acceptance Scenarios**:

1. **[Unit: Function I/O]** **Given** `dsh-plugin-lark-bridge` 通过 `workspace:*` 依赖 `dsh-plugin-meta-tools` 且两包均需发布，**When** 批量发布脚本计算发布顺序，**Then** `dsh-plugin-meta-tools` 严格排在 `dsh-plugin-lark-bridge` 之前，私有包 `dsh-plugin-template` 被排除。
2. **[Unit: Function I/O]** **Given** 某包当前 `package.json` 版本已存在于 npm registry，**When** 批量发布脚本执行，**Then** 自动跳过该包并继续发布其余尚未上线的包，保证失败重跑幂等。
3. **[Unit: Function I/O]** **Given** 待发布包经 `pnpm pack` 生成 tarball，**When** manifest 仍含未解析的 `workspace:` 或 `catalog:` 协议，**Then** 脚本在调用 `npm publish` 前立即报错中止。
4. **[Unit: Function I/O]** **Given** `main` 分支存在未消费的 `.changeset/*.md`，**When** `publish.yml` 在 `push` 到 `main` 时运行，**Then** `changesets/action` 创建或更新 `Version Packages` PR 而不触发 npm 发布；合并该 PR 后无剩余 changeset 时执行批量发布并由 `changeset tag` 创建 `<pkg-name>@<version>` tag 与 GitHub Release。

---

### User Story 4 - 全面移除旧单包发布路径并同步工程流程文档 (Priority: P2)

维护者与 Agent 使用统一的 Changesets 流程完成日常交付与发版，仓库中不再存在已废弃的 `release-package.ts` / `release-archive.ts` 双轨逻辑，交付 skill、发布 skill、脚本清单与文档全部保持单一事实源。

**Why this priority**: 避免两套 CHANGELOG 格式与两套发版命令并存造成误操作和文档漂移。

**Independent Test**: 运行全仓 `pnpm full-check`，确认文档链接守护测试（`tests/package-agents-docs.test.ts`）、脚本类型检查与单测全部通过，且无对已移除脚本的残留引用。

**Acceptance Scenarios**:

1. **[Unit: Function I/O]** **Given** 已移除 `scripts/release-package.ts` 与 `scripts/release-archive.ts`，**When** 运行 `pnpm full-check`，**Then** 全部脚本类型检查、单测与全仓文档链接/层级守护测试以退出码 0 通过。
2. **[Unit: Function I/O]** **Given** 查阅 `AGENTS.md`、`docs/development.md`、`docs/scripts.md`、`.agents/skills/release/SKILL.md` 与 `.agents/skills/speckit-worktree-finish/SKILL.md`，**When** 核对发版与交付指引，**Then** 全部统一指向 Changesets（`.changeset/*.md`、`pnpm changeset`、`Version Packages` PR 与 `publish.yml`）。

---

### Edge Cases

- `push` 到 `main` 时若 `github.event.before` 为 40 个 `0` 或因历史改写无法在本地仓库解析，CI MUST 回退至全仓校验（`--all`）。
- `.changeset/*.md` 或 `.changeset/config.json` 发生变更时，`scripts/affected.ts` MUST 将其识别为根级变更（`runRoot: true`），不因误判空范围导致跳过检查。
- 批量发布过程中部分包已发布成功、后续包失败时，重新运行 `publish.yml`（含手动 `workflow_dispatch`）MUST 通过 `publish-guard` 跳过已上线版本并仅发布剩余包。
- `workspace:*` 依赖图若意外出现循环依赖，拓扑排序函数 MUST 抛出明确错误并中止发布。
- 私有包（`private: true`，如 `dsh-plugin-template`）MUST 同时被 `.changeset/config.json` 的 `ignore` 与批量发布脚本双层过滤，禁止进入版本升级或 npm 发布。
- 变更仅涉及 `docs/` 或根级 Markdown 文档时，CI MUST 继续触发 `runRoot: true`，确保文档守护测试与 Biome 门禁执行。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `.github/workflows/ci.yml` MUST 在顶层声明最小权限 `permissions: contents: read`，并为每个 job 配置 `timeout-minutes`。
- **FR-002**: `.github/workflows/ci.yml` MUST 配置 `concurrency`，按工作流与 PR 编号或 ref 分组；`pull_request` 与 `workflow_dispatch` 启用 `cancel-in-progress`，`push` 与 `merge_group` 禁用 `cancel-in-progress`。
- **FR-003**: `.github/workflows/ci.yml` MUST 监听 `pull_request`、`push`（限定 `branches: [main]`）、`merge_group` 与 `workflow_dispatch`，按事件选择正确基准 ref（`push` 使用 `before` SHA 并在全零或不可达时回退 `--all`；`merge_group` 使用 `merge_group.base_sha`；`pull_request` 使用 `origin/<base_ref>`）。
- **FR-004**: `.github/workflows/ci.yml` 的 `detect` job MUST 向 `$GITHUB_STEP_SUMMARY` 写入可读 Markdown 摘要，包含运行模式、基线、`check-root` 状态、受影响包列表及当前待发布 changeset 摘要（不因缺少 changeset 阻断 PR）。
- **FR-005**: `scripts/affected.ts` 在遇到未匹配现存 workspace 包的 `packages/<dir>/` 路径时 MUST 触发全仓校验（`runRoot: true`、`allPackages: true`），并将 `.changeset/` 纳入根级校验触发前缀；同时提供可单测的摘要格式化与 changeset 清单读取能力。
- **FR-006**: 仓库 MUST 引入 `@changesets/cli`（经根 `pnpm-workspace.yaml` 的 `catalog:` 统一管理）并配置 `.changeset/config.json`（`changelog: "@changesets/cli/changelog"`、`access: "public"`、`baseBranch: "main"`、`updateInternalDependencies: "patch"`、`ignore: ["dsh-plugin-template"]`），在根 `package.json` 提供 `changeset`、`changeset:add`、`version-packages` 与 `release:publish` 脚本。
- **FR-007**: 仓库 MUST 新增 `scripts/add-changeset.ts`（仅依赖 `node:*` 内置模块），提供非交互式 CLI（如 `--pkg <短名|包名>:<patch|minor|major>` 可重复传参、`--summary <文案>`、可选 `--name <slug>`），自动解析包名、拒绝私有包与非法级别，并将标准格式文件写入 `.changeset/<name>.md`。
- **FR-008**: 仓库 MUST 新增 `scripts/changeset-publish.ts`（仅依赖 `node:*` 内置模块），负责：过滤非私有包、按 workspace 内部依赖拓扑排序（检测环）、通过 `scripts/publish-guard.ts` 跳过已发布版本、对每个待发包执行上游构建与 `full-check`、经 `pnpm pack` 打包并校验 tarball manifest 无 `workspace:` / `catalog:` 残留、调用 `npm publish <tgz>` 通过 OIDC 发布，最后调用 `pnpm changeset tag` 创建 `<pkg-name>@<version>` tag。
- **FR-009**: `.github/workflows/publish.yml` MUST 保持文件名不变以兼容既有 npm Trusted Publisher 绑定，监听 `push`（限定 `branches: [main]`）与 `workflow_dispatch`，声明最小权限（`contents: write`、`pull-requests: write`、`id-token: write`）、串行 `concurrency`（`cancel-in-progress: false`）与 `timeout-minutes`，通过 `changesets/action` 自动管理 `Version Packages` PR 与调用 `pnpm release:publish` 执行批量 OIDC 发布。
- **FR-010**: `.github/workflows/ci.yml` 与 `.github/workflows/publish.yml` 中的 `pnpm/action-setup@v4` MUST 移除硬编码 `version`，统一读取根 `package.json` 的 `packageManager` 字段。
- **FR-011**: 仓库 MUST 移除已废弃的 `scripts/release-package.ts` 与 `scripts/release-archive.ts`（保留 `scripts/publish-guard.ts`），同步重构根级单测，并更新 `AGENTS.md`、`docs/development.md`、`docs/scripts.md`、`docs/testing.md`、`.agents/skills/release/SKILL.md` 与 `.agents/skills/speckit-worktree-finish/SKILL.md`。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `tests/affected.test.ts` 覆盖删包触发全仓校验、`.changeset/` 根级触发与 Step Summary 渲染用例；`tests/release-scripts.test.ts` 覆盖非交互式 changeset 生成（含包名解析、私有包拒绝、非法级别拒绝）、发布拓扑排序、环检测、私有包排除、manifest 协议残留校验与 `publish-guard` 幂等跳过。
- **SC-002**: `pnpm changeset status` 在本地无报错运行，且 `.changeset/config.json` 正确识别全部 5 个公开包并忽略 `dsh-plugin-template`。
- **SC-003**: `.github/workflows/ci.yml` 与 `.github/workflows/publish.yml` 满足全部权限、并发、超时、多事件基线解析、摘要输出与 Changesets OIDC 批量发布要求。
- **SC-004**: 全仓 `pnpm full-check` 以退出码 0 通过。

## Assumptions

- 仓库已在 npmjs.com 为 5 个公开包将 Trusted Publisher 绑定至 `.github/workflows/publish.yml`（仓库 `FanetheDivine/dsh-plugins`，Environment 留空），无需 `NPM_TOKEN` 密钥。
- 使用 `changesets/action` 自动创建 `Version Packages` PR 前，仓库维护者需在 GitHub Settings（`Actions -> General -> Workflow permissions`）勾选「Allow GitHub Actions to create and approve pull requests」。
- 本次引入 Changesets 替代手动编辑 `packages/<pkg>/CHANGELOG.md`，与 `.specify/constitution.md` 原则 III 中「交付前维护 `CHANGELOG.md`」条款存在流程演进差异，将在 `plan.md` 的 Complexity Tracking 中按宪章治理条款明确记录（如需正式修订宪章可另行执行 `/speckit-constitution`）。
- `docs/` 与根级 `.md` 文件变更继续触发 `runRoot: true`，以保障全仓文档守护测试与 Biome 检查生效。
- 本次变更不涉及任何插件包运行时代码、前端 UI 或宿主通信，不适用 `[Real-Device: DSH]` 隔离真机验证。
