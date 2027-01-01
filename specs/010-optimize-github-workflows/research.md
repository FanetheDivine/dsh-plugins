# Research: 优化与加固 GitHub Actions 工作流

## Repository Findings

- `.github/workflows/ci.yml` 当前监听 `pull_request` 与 `workflow_dispatch`，包含 `detect`、`check-root`、`check-package` 与 `ci-status` 四个 job。
- `.github/workflows/ci.yml` 缺少顶层 `permissions`、`concurrency`、各 job 的 `timeout-minutes`、`push`（`main` 分支）与 `merge_group` 触发器，且 `detect` 未向 `$GITHUB_STEP_SUMMARY` 输出范围摘要。
- `.github/workflows/ci.yml` 的 `detect` job 固定使用 `origin/${{ github.base_ref || 'main' }}` 作为 `scripts/affected.ts --base` 参数；在 `push` 到 `main` 时 `origin/main` 与 `HEAD` 指向同一提交，直接比较会得到空变更集；在 `merge_group` 时应以 `github.event.merge_group.base_sha` 为基准。
- `.github/workflows/publish.yml` 监听 `dsh-plugin-*@*` tag 推送，使用 `actions/checkout@v4` 默认浅克隆（`fetch-depth: 1`），仅校验 tag 名称、非私有包与 `package.json` 版本一致，未校验 tag 指向的提交是否属于 `origin/main` 历史，也未配置 `timeout-minutes`。
- `scripts/affected.ts` 通过 `computeAffected` 解析变更路径与 workspace 反向依赖图；当 `packages/<dir>/` 下的目录不在当前 `workspacePackages` 列表中（例如整包被删除）时，代码直接跳过该路径，未置位 `runRoot` 或 `allPackages`。
- `tests/package-agents-docs.test.ts` 与全仓 Biome 检查归属于 `pnpm check:root`，因此 `docs/` 与根级 Markdown 变更保持触发 `runRoot: true` 是必要门禁，不可跳过。
- `package.json` 已声明 `"packageManager": "pnpm@11.7.0"`，`.github/workflows/ci.yml` 与 `.github/workflows/publish.yml` 当前在 `pnpm/action-setup@v4` 中另行硬编码 `version: 11.7.0`。
- `.specify/constitution.md` 原则 II、IV、V、VII 约束：根级脚本与测试变更须补齐纯函数单测并覆盖边界场景，通过全仓 `pnpm full-check`；`scripts/` 仅依赖 `node:*` 内置模块且使用可擦除语法 TypeScript；全部引用仅限公网 URL 与仓库相对路径。
- `docs/development.md` 的「CI 与发布」节与 `docs/scripts.md` 归属当前 CI/发布工作流与脚本职责说明，行为变化后需同步更新。
- 仓库尚未通过 `dsh-plugin-*@*` tag 发布过历史版本，各包 `packages/*/CHANGELOG.md` 均为仅含 `# Changelog` 的空模板，无 `packages/*/changelogs/` 历史归档文件。
- 5 个公开包在 npmjs.com 的 Trusted Publisher 均绑定至工作流文件 `publish.yml`（仓库 `FanetheDivine/dsh-plugins`，Environment 留空），引入 Changesets 后执行 `npm publish` 的工作流文件名 MUST 保持为 `.github/workflows/publish.yml`。
- `@changesets/cli` 默认的 `changeset publish` 直接调用 `npm publish`，不会解析 `workspace:*`（如 `lark-bridge` 依赖 `meta-tools`）与 `catalog:` 协议；发布步骤需复用 `pnpm pack` 解析协议并校验 manifest，再由 Node 24 的 `npm publish <tgz>` 通过 OIDC Trusted Publishing 发布，并按 workspace 依赖拓扑排序（先 `dsh-plugin-meta-tools` 后 `dsh-plugin-lark-bridge`）。
- `.specify/constitution.md` 原则 III 当前要求交付前维护受影响包的 `CHANGELOG.md`，引入 Changesets 后改由 `.changeset/*.md` 驱动版本与 `CHANGELOG.md` 生成，需按宪章治理规则与用户确认是否全面替换旧脚本及对齐交付流程文档。
- 全部 6 个 `packages/*/package.json` 均存在 `"release": "node ../../scripts/release-package.ts <dir>"`，且 `scripts/publish-guard.ts` 与 `.agents/skills/release/scripts/wait-npm-version.ts` 导入了 `scripts/release-archive.ts` 的 `resolvePackageDir`；移除旧脚本时须同步迁移 `resolvePackageDir` 并清理这 6 处脚本声明。
- npm 上 `@changesets/cli` 最新稳定版为 `3.2.0`（发布于 2026-12-11），满足 pnpm `minimumReleaseAge` 策略；`tests/dependency-versions.test.ts` 仅校验 `@deepseek-ai/*` 族，根 `catalog:` 引入 `'@changesets/cli': '^3.2.0'` 无冲突。

## Technical Decisions

### Decision 1: 共享工作区包解析函数归属

- **Decision**: 在 `scripts/affected.ts` 中新增导出 `resolvePackageDir(rootDir, pkgSelector)` 并为 `WorkspacePackage` 增加可选 `version?: string` 字段，供 `scripts/publish-guard.ts`、`scripts/add-changeset.ts`、`scripts/changeset-publish.ts` 与 `.agents/skills/release/scripts/wait-npm-version.ts` 统一复用。
- **Rationale**: `scripts/affected.ts` 已承担 `discoverWorkspacePackages` 职责，集中放置可避免新建碎片化工具文件，且可选 `version` 字段完全兼容既有单测夹具。
- **Alternatives considered**: 保留 `scripts/release-archive.ts` 仅导出 `resolvePackageDir`——会残留语义过时的文件名与无用归档代码，不利于单一事实源维护。

### Decision 2: CI 多事件基线解析与 Step Summary 生成

- **Decision**: `.github/workflows/ci.yml` 新增 `push`（`branches: [main]`）与 `merge_group` 触发器，在 `detect` job 中按 `github.event_name` 选择基准（`push` 使用有效 `github.event.before`，全零或不可达回退 `--all`；`merge_group` 使用 `github.event.merge_group.base_sha`；`pull_request` 使用 `origin/<base_ref>`），并由 `scripts/affected.ts` 新增的 `--summary-file` 与 `--event` 参数直接渲染 Markdown 摘要写入 `$GITHUB_STEP_SUMMARY`。
- **Rationale**: 将摘要格式化与 `.changeset/*.md` 读取封装为纯函数并纳入 `tests/affected.test.ts`，避免在 YAML 中拼接复杂内联脚本；按事件选择基线可消除 `push` 到 `main` 时对比 `origin/main...HEAD` 产出空变更集的隐患。
- **Alternatives considered**: 在 YAML 中通过 inline `node -e` / `jq` 拼接 Step Summary——难以通过 `tsconfig.scripts.json` 类型检查与 Vitest 单测覆盖。

### Decision 3: Agent 友好的非交互式 `scripts/add-changeset.ts`

- **Decision**: 新增纯 `node:*` 脚本 `scripts/add-changeset.ts`（`pnpm changeset:add`），支持 `--pkg <短名|包名>:<patch|minor|major>`（可重复）、`--summary <说明>` 与可选 `--name <slug>`，校验包存在性、非私有性与级别合法性后写入标准 `.changeset/<slug>.md`。
- **Rationale**: `@changesets/cli` 原生 `pnpm changeset` 为交互式 TUI，在非 TTY Agent 会话中不可直接操作；提供声明式 CLI 可让 `speckit-worktree-finish` 稳定自动维护 changeset。
- **Alternatives considered**: 让 Agent 手工拼写 `.changeset/*.md`——缺少对包名拼写、私有包 `dsh-plugin-template` 误选与重复包冲突的确定性防护。

### Decision 4: Changesets + pnpm + OIDC 拓扑批量发布

- **Decision**: `.github/workflows/publish.yml` 保持文件名不变，改由 `push`（`branches: [main]`）与 `workflow_dispatch` 触发，通过 `changesets/action@v1` 自动维护 `Version Packages` PR；合并后调用 `pnpm release:publish`（`node scripts/changeset-publish.ts`），依次完成公开包拓扑排序、`publish-guard` 跳过已上线版本、逐包上游构建与 `full-check`、`pnpm pack` 与 manifest 协议残留断言、`npm publish <tgz>`（OIDC Trusted Publishing）以及 `pnpm changeset tag`。
- **Rationale**: 既保留 5 个公开包在 npmjs.com 上既有的 `publish.yml` Trusted Publisher 绑定，又解决默认 `changeset publish` 无法解析 `workspace:*` / `catalog:` 的问题，并保证 `dsh-plugin-meta-tools` 始终先于 `dsh-plugin-lark-bridge` 发布且失败重跑幂等。
- **Alternatives considered**: 直接使用 `changeset publish` 或 `pnpm publish`——前者不解析 `workspace:*` / `catalog:`，后者绕过了已验证的 tarball manifest 协议断言与 Node 24 原生 `npm publish <tgz>` OIDC 路径。
