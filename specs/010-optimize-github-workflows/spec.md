# Feature Specification: 优化与加固 GitHub Actions 工作流

**Feature Branch**: `chore/010-optimize-github-workflows`

**Created**: 2027-01-01

**Status**: Draft

**Affected Packages**: `root`

**Input**: User description: "优化当前 GitHub Actions 工作流：完成 CI 工作流加固（并发控制、最小权限、补齐 main push 与 merge_group 触发、作业超时、受影响范围摘要、删包边界检测）以及 Publish 工作流 tag 的 main 分支归属校验。"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - CI 工作流具备完整门禁、资源控制与可观测摘要 (Priority: P1)

维护者提交 PR、将变更合入 `main` 或通过合并队列集成时，CI 工作流按最小权限运行，自动取消同一 PR 上过时的旧运行，防止异常 job 长时间挂起，并在 Actions 页面直接展示本次受影响范围摘要。

**Why this priority**: CI 是全仓质量门禁，补齐主分支与合并队列覆盖、最小权限与并发/超时保护可直接降低漏检与额度浪费风险。

**Independent Test**: 通过单测验证受影响范围计算与摘要渲染 `[Unit: Function I/O]`，并通过结构校验与静态检查验证 `.github/workflows/ci.yml` 的触发器、权限、并发组、超时与基准 ref 解析逻辑。

**Acceptance Scenarios**:

1. **[Unit: Function I/O]** **Given** PR 触发 `ci.yml` 且连续推送新提交，**When** 新运行启动，**Then** 同一 PR 并发组中未完成的旧运行被自动取消；`push` 到 `main` 与 `merge_group` 的运行不被后续推送中途取消。
2. **[Unit: Function I/O]** **Given** 代码合入 `main` 触发 `push` 事件或合并队列触发 `merge_group` 事件，**When** `detect` job 计算受影响范围，**Then** `push` 事件以推送前提交为基准（基线不可用或为全零 SHA 时回退全仓模式），`merge_group` 事件以合并队列基线提交为基准，不出现因对比 `origin/main...HEAD` 导致的空范围漏检。
3. **[Unit: Function I/O]** **Given** `detect` job 完成范围计算，**When** 查看该次 workflow 运行页面，**Then** Step Summary 清晰列出触发模式、是否运行 `check-root`、是否全仓校验以及受影响包列表。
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

### User Story 3 - Publish 工作流强制校验发布 tag 归属 `main` 分支 (Priority: P1)

维护者推送 `dsh-plugin-*@*` tag 触发 npm 发布时，Publish 工作流先验证该 tag 指向的提交已进入 `origin/main` 历史，再执行依赖安装、校验与发布；从特性分支或未合并提交打出的 tag 在安装依赖前被拒绝。

**Why this priority**: 防止未经过审查与合并的分支代码通过 tag 直接发布到 npm 公共仓库。

**Independent Test**: 审查与校验 `.github/workflows/publish.yml` 的完整历史检出、`origin/main` 拉取与祖先校验步骤，并通过本地临时 git 仓库验证祖先判定命令行为 `[Unit: Function I/O]`。

**Acceptance Scenarios**:

1. **[Unit: Function I/O]** **Given** tag 指向的提交位于 `origin/main` 历史中，**When** 执行 `main` 归属校验步骤，**Then** 校验通过并继续后续包解析与发布流程。
2. **[Unit: Function I/O]** **Given** tag 指向未合入 `origin/main` 的旁支提交，**When** 执行 `main` 归属校验步骤，**Then** 步骤输出明确错误并以非零状态码退出，不执行 `npm publish`。

---

### Edge Cases

- `push` 到 `main` 时若 `github.event.before` 为 40 个 `0` 或因历史改写无法在本地仓库解析，CI MUST 回退至全仓校验（`--all`），不得因 `git diff` 失败或空结果跳过检查。
- `detect` 计算结果为无受影响包且不跑根级检查时，Step Summary MUST 明确显示无受影响范围，且 `ci-status` 保持正常通过。
- `packages/` 根目录直接出现散落文件（例如 `packages/README.md`）时，保持按根级变更触发 `runRoot: true`。
- `publish.yml` 在 tag 推送场景下检出仓库时，本地可能尚未拉取 `refs/remotes/origin/main`；校验前 MUST 显式拉取 `origin/main` 并具备完整提交历史，避免浅克隆导致误判。
- 变更仅涉及 `docs/` 或根级 Markdown 文档时，MUST 继续触发 `runRoot: true`，确保文档链接与层级守护测试执行。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `.github/workflows/ci.yml` MUST 在顶层声明最小权限 `permissions: contents: read`。
- **FR-002**: `.github/workflows/ci.yml` MUST 配置 `concurrency`，按工作流与 PR 编号或分支 ref 分组；`pull_request` 与 `workflow_dispatch` 启用 `cancel-in-progress`，`push` 与 `merge_group` 禁用 `cancel-in-progress`。
- **FR-003**: `.github/workflows/ci.yml` MUST 在保留 `pull_request` 与 `workflow_dispatch` 的前提下新增 `push`（限定 `branches: [main]`）与 `merge_group` 触发器，并按触发事件正确解析基准 ref（`push` 使用 `before` SHA 且不可达时回退 `--all`，`merge_group` 使用 `merge_group.base_sha`，`pull_request` 使用 `origin/<base_ref>`）。
- **FR-004**: `.github/workflows/ci.yml` 的每个 job 与 `.github/workflows/publish.yml` 的 `publish` job MUST 设置明确的 `timeout-minutes`。
- **FR-005**: `.github/workflows/ci.yml` 的 `detect` job MUST 向 `$GITHUB_STEP_SUMMARY` 写入可读 Markdown 摘要，包含运行模式、基线、`check-root` 状态及受影响包列表。
- **FR-006**: `scripts/affected.ts` 在遇到 `packages/<dir>/` 路径对应目录不存在于当前 workspace 包集合时 MUST 触发全仓校验（`runRoot: true`、`allPackages: true`），并提供可单测的摘要格式化输出能力。
- **FR-007**: `.github/workflows/publish.yml` MUST 在校验包与发布之前验证 tag 指向的提交属于 `origin/main` 祖先历史；不满足时立即失败退出。
- **FR-008**: 根级文档（`docs/development.md` 与 `docs/scripts.md`）MUST 同步反映更新后的 CI 触发范围、摘要输出、删包检测与 Publish 的 `main` 分支校验规则。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `tests/affected.test.ts` 新增并覆盖删包目录触发全仓校验与 Markdown 摘要输出用例，核心逻辑破坏时测试明确失败。
- **SC-002**: `.github/workflows/ci.yml` 与 `.github/workflows/publish.yml` 通过语法与规则核对，满足权限、并发、超时、多事件基线解析、摘要写入与 `main` 归属校验全部要求。
- **SC-003**: 全仓 `pnpm full-check` 以退出码 0 通过（含根级脚本与测试类型检查、Biome lint、根级单测及全仓各包完整校验）。

## Assumptions

- 本次优化聚焦于 CI 工作流加固、`scripts/affected.ts` 边界修复与 Publish 的 `main` 分支归属校验，不引入 `changesets` 或多包批量联动发版机制。
- `docs/` 与根级 `.md` 文件变更继续触发 `runRoot: true`，以保障 `tests/package-agents-docs.test.ts` 与 Biome 门禁持续生效。
- `pnpm/action-setup@v4` 移除硬编码 `version` 改为读取根 `package.json` 的 `packageManager` 字段，避免工作流与 `package.json` 版本漂移。
- 本次变更仅涉及根级工作流配置、脚本、根级单测与文档，不涉及任何插件包运行时代码、前端 UI 或宿主通信，不适用 `[Real-Device: DSH]` 真机测试。
