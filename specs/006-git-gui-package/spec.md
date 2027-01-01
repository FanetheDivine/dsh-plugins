# Feature Specification: Add `dsh-plugin-git-gui` Placeholder Package

**Feature Branch**: `feat/006-git-gui-package`

**Created**: 2027-01-02

**Status**: Draft

**Affected Packages**: `packages/git-gui`, `root`

**Input**: User description: "我要增加一个vscode风格的git gui。帮我起个名字。然后发npm上 先占个坑" — 用户确认包名为 `dsh-plugin-git-gui`，采用「仓内建包再发」方式。

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Create `dsh-plugin-git-gui` Package in Monorepo (Priority: P1)

作为插件维护者，我希望在 monorepo 中新建公开插件包 `packages/git-gui`（npm 包名 `dsh-plugin-git-gui`，版本 `0.1.0`），作为后续 VS Code 风格 Git GUI 插件的干净骨架，可直接被 DSH 宿主安装与启用，同时完全通过全仓静态检查、测试与打包校验。

**Why this priority**: 先在仓内建立规范的包目录、清单、构建、测试与文档结构，是发布到 npm 占坑与后续持续迭代的前提。

**Independent Test**: `[Unit: Function I/O]` 运行 `pnpm --filter dsh-plugin-git-gui full-check` 与 `pnpm full-check`，确认类型检查、代码规范、单测、压缩构建、产物新鲜度及 `npm pack --dry-run` 进出包边界全部通过。

**Acceptance Scenarios**:

1. **Given** monorepo 工作区处于 `feat/006-git-gui-package` 分支，**When** 运行 `pnpm install` 与 `pnpm --filter dsh-plugin-git-gui full-check`，**Then** 新包成功构建产出 `dist/index.mjs` 与 `dist/client.js`，无 `.d.ts` 产物，单测与打包进出包边界校验全部通过。
2. **Given** 根级包清单与文档测试已同步登记 `packages/git-gui`，**When** 运行 `pnpm full-check`，**Then** 全仓根级测试与所有子包 `full-check` 均通过，文档单向链接与依赖版本一致性校验零失败。
3. **Given** `dsh-plugin-git-gui` 为最小占位插件，**When** 宿主加载并启用该插件，**Then** 宿主入口与浏览器入口正常激活且无报错，不注册任何示例工具或示例界面，在「插件」页正确展示中英文标题与说明。

---

### User Story 2 - Publish `0.1.0` to npm and Bind Trusted Publisher (Priority: P1)

作为插件维护者，我希望将 `dsh-plugin-git-gui@0.1.0` 发布到 npm 完成包名占坑，并为该包绑定本仓库的 GitHub Actions Trusted Publisher，使后续发版可通过 CI OIDC 自动完成。

**Why this priority**: 用户核心诉求是第一时间在 npm 上抢占 `dsh-plugin-git-gui` 包名，并打通仓库既有的自动化发布链路。

**Independent Test**: 通过 `npm view dsh-plugin-git-gui version` 与 `npm trust list dsh-plugin-git-gui` 直接核验 npm 注册表包记录与 Trusted Publisher 绑定结果。

**Acceptance Scenarios**:

1. **Given** `packages/git-gui` 通过 `pnpm full-check` 且本机 npm 已登录，**When** 在 `packages/git-gui` 执行打包校验与 `npm publish`，**Then** npmjs.com 上成功创建 `dsh-plugin-git-gui@0.1.0` 公开包记录，tarball 仅包含发布白名单文件。
2. **Given** `dsh-plugin-git-gui@0.1.0` 已发布到 npm，**When** 为 `dsh-plugin-git-gui` 绑定 `FanetheDivine/dsh-plugins` 的 `publish.yml` Trusted Publisher，**Then** `npm trust list dsh-plugin-git-gui` 显示该工作流已成功绑定。

---

### Edge Cases

- 发布到 npm 前若检测到 `dsh-plugin-git-gui` 已被抢注，应立即中止发布并回报状态。
- 占位插件的 `package.json` 不得保留 `private: true` 或残留 `template` / `demo` 相关字段与文案。
- `pnpm pack` 生成的 tarball 中不得残留 `catalog:` 或 `workspace:*` 协议，不得包含 `src/`、`tests/`、`rdt/`、`docs/` 等内部目录。
- 本次 `0.1.0` 已直接发布到 npm，仓库内不添加 `.changeset/*.md`，避免合并至 `main` 后立即触发无意义的 `0.1.1` 发布 PR。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 仓库 MUST 新增 `packages/git-gui` 公开插件包，包名为 `dsh-plugin-git-gui`，初始版本为 `0.1.0`，许可为 `MIT`，且不包含 `private: true`。
- **FR-002**: `packages/git-gui` MUST 提供最小可装载的宿主入口（导出 `name`、`inject`、`apply`、`Config`）与浏览器入口（导出 `apply` 并注册中英双语前端字典），不含任何模板示例工具、示例槽位或演示文案。
- **FR-003**: `packages/git-gui` MUST 提供 `cordis.patch.yml`、中英文包级元数据（`locale/zh.json`、`locale/en.json`）、公开用户向 `README.md`（含 npm 版本徽标与简介）、包内技术文档（`AGENTS.md`、`docs/how-it-works.md`、`docs/known-risks.md`）及隔离真机测试骨架（`rdt/cases.md`、`rdt/env-config.ts`、`rdt/run-test.ts`、`rdt/browser-test.ts`）。
- **FR-004**: `packages/git-gui` MUST 复用根 `catalog:` 管理全部 `@deepseek-ai/*` 与共享开发依赖，配置 `tsdown --minify` 双组构建（无 `.d.ts` 输出），并配备自封闭单测、产物新鲜度测试与 `npm pack --dry-run` 进出包边界测试。
- **FR-005**: 仓库根级文件（`AGENTS.md`、`README.md`、`docs/development.md`、`tests/package-agents-docs.test.ts` 与 `pnpm-lock.yaml`）MUST 同步登记 `packages/git-gui`。
- **FR-006**: 验证通过后 MUST 将 `dsh-plugin-git-gui@0.1.0` 发布至 npm 公共注册表，并为其绑定 `FanetheDivine/dsh-plugins` 仓库的 `publish.yml` GitHub Actions Trusted Publisher。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `pnpm --filter dsh-plugin-git-gui full-check` 与全仓 `pnpm full-check` 均以退出码 0 通过。
- **SC-002**: `npm view dsh-plugin-git-gui version` 返回 `0.1.0`，且发布包文件列表仅包含构建产物、`cordis.patch.yml`、`locale/*.json`、`README.md` 与 `package.json`。
- **SC-003**: `npm trust list dsh-plugin-git-gui` 确认已绑定 `FanetheDivine/dsh-plugins` 的 `publish.yml`。
- **SC-004**: 在隔离 DSH 宿主真机环境中完成 `dsh-plugin-git-gui` 的装载验证，确认插件可激活且插件页元数据展示正常、控制台零报错。

## Assumptions

- 本次仅构建最小可装载的 `0.1.0` 占位骨架并完成 npm 占坑与 Trusted Publisher 绑定，VS Code 风格 Git GUI 的具体面板、Git 命令与交互功能留待后续独立需求设计实现。
- 当前占位包暂不添加自定义 `icon.svg`，待正式功能阶段统一设计图标。
- 发布过程通过 `pnpm pack` 生成已解析 `catalog:` 的 tarball 再由 `npm publish <tarball>` 上传，确保发布清单无协议残留。
