# Implementation Plan: 优化 GitHub Actions 工作流并全面接入 Changesets

**Branch**: `chore/010-optimize-github-workflows` | **Date**: 2027-01-01 | **Spec**: [spec.md](./spec.md)

## Summary

加固 `.github/workflows/ci.yml`（最小权限、分事件并发策略、补齐 `main` push 与 `merge_group` 触发及基线解析、作业超时、Step Summary 输出、移除硬编码 pnpm 版本），修复 `scripts/affected.ts` 删包漏检与 `.changeset/` 识别；同时全面接入 Changesets（`@changesets/cli`、`.changeset/config.json`、`scripts/add-changeset.ts`、`scripts/changeset-publish.ts` 与基于 `changesets/action@v1` 的 `.github/workflows/publish.yml` OIDC 拓扑批量发布），并清理废弃的旧单包发布脚本、各包 `scripts.release` 与工程文档/skill。

## Technical Context

**Language/Version**: TypeScript（Node.js >= 24.9.0 原生执行可擦除语法脚本，pnpm 11.7.0 workspace）
**Affected Packages**: `root`（工作流、脚本、测试、文档、skill、Changesets 配置）；全部 6 个 `packages/*/package.json` 仅移除指向已删脚本的死 `"release"` 条目，无运行时/构建/前端改动
**Primary Dependencies**: `@changesets/cli`（根 `pnpm-workspace.yaml` `catalog:` 与根 `package.json` `devDependencies`）；`scripts/*.ts` 严格仅依赖 `node:*` 内置模块
**Build & Quality**: Biome、TypeScript（`tsconfig.scripts.json`、`tsconfig.test.json`）、全仓 `pnpm full-check`
**Testing**: Vitest 根级单测（`pnpm test:root`）与全仓各包 `full-check`
**Target Platform**: GitHub Actions（`ubuntu-latest`、Node 24、npm OIDC Trusted Publishing）与本地跨平台 CLI（Windows/macOS/Linux）
**Constraints**: 保留 `.github/workflows/publish.yml` 文件名兼容既有 Trusted Publisher 绑定；严格按 workspace 依赖拓扑顺序发布（先 `dsh-plugin-meta-tools` 后 `dsh-plugin-lark-bridge`）；tarball manifest 零 `workspace:` / `catalog:` 残留；失败重跑幂等

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Gate | Status | Notes |
| --- | --- | --- |
| Principle I (宿主依赖版本) | PASS | 不修改任何 `@deepseek-ai/*` 依赖；新增 `@changesets/cli` 统一纳入根 `catalog:` 与根 `devDependencies` |
| Principle II (测试原则) | PASS | 新增与修改的全部核心逻辑（删包检测、Step Summary、changeset 读写、拓扑排序、环检测、manifest 协议校验、幂等过滤）均编写纯 Node 自封闭单测，无时钟/路径/外网依赖 |
| Principle III (文档结构与规范) | JUSTIFIED DEVIATION | 同步更新全部归属文档并遵守单向引用；用户明确选择全面转向 Changesets（交付前维护 `.changeset/*.md` 并由 `changeset version` 自动生成 `CHANGELOG.md`），替代原则 III 原有手写 `packages/<pkg>/CHANGELOG.md` 约定，已记入 Complexity Tracking |
| Principle IV (质量门禁) | PASS | 变更涉及根级配置、脚本与锁文件，交付前执行全仓 `pnpm full-check` |
| Principle V (公开引用与敏感信息) | PASS | 全部提交文件仅含仓库相对路径与公网 URL，无令牌或本机绝对路径 |
| Principle VI (前端 UI 与国际化) | N/A | 不涉及前端 UI、DOM 或 locale 资源 |
| Principle VII (脚本规范与输出克制) | PASS | `scripts/affected.ts`、`scripts/add-changeset.ts`、`scripts/changeset-publish.ts` 均使用可擦除语法 `.ts`、仅依赖 `node:*`、含 `#!/usr/bin/env node` 与 `-h`/`--help`、输出简洁阶段行 |
| Principle VIII (工具变更性能与引用稳定) | N/A | 不涉及会话作用域工具影子或包装器 |
| Package `AGENTS.md` Constraints | PASS | 仅删除 6 个 `packages/*/package.json` 的废弃 `"release"` script，不触及任何子包源码、配置或文档 |

## Project Structure

### Documentation (this feature)

```text
specs/010-optimize-github-workflows/
├── spec.md              # 已确认功能规格
├── research.md          # 仓库调研与技术决策
├── plan.md              # 本实现计划
├── quickstart.md        # 本地可运行验证步骤
└── tasks.md             # 分阶段可执行任务清单（/speckit-tasks）
```

### Source Code (monorepo paths)

```text
.changeset/
├── config.json          # Changesets 仓库配置（忽略 dsh-plugin-template，自动联动内部依赖）
└── README.md            # 标准 Changesets 目录说明

.github/workflows/
├── ci.yml               # 权限/并发/超时/main push + merge_group/Step Summary/packageManager
└── publish.yml          # main push + workflow_dispatch，changesets/action@v1 + OIDC 批量发布

scripts/
├── affected.ts          # 扩展删包全仓触发、.changeset/ 根级触发、resolvePackageDir、摘要格式化
├── add-changeset.ts     # 新增：非交互式 changeset 生成 CLI（供 Agent 与开发者使用）
├── changeset-publish.ts # 新增：拓扑排序 + publish-guard + full-check + pnpm pack + OIDC publish + changeset tag
└── publish-guard.ts     # 复用 affected.ts 的 resolvePackageDir

# 移除：
# - scripts/release-package.ts
# - scripts/release-archive.ts

tests/
├── affected.test.ts        # 补充删包全仓触发、.changeset/ 根级触发、pending changeset 解析与摘要渲染测试
├── release-scripts.test.ts # 覆盖 add-changeset、changeset-publish 拓扑/环/manifest/幂等过滤、publish-guard、wait-npm-version
└── script-utils.test.ts    # 移除已删 release-archive 测试段，保留 proc-lib 与 spec-number-lib 测试

packages/*/package.json     # 6 个包移除指向已删脚本的 `"release"` script
package.json                # 更新 scripts 与 devDependencies (`@changesets/cli`: `catalog:`)
pnpm-workspace.yaml         # catalog 新增 `@changesets/cli`
AGENTS.md                   # 更新常用命令说明
docs/development.md         # 更新命令参考、CI 与 Changesets 发布说明及文件地图
docs/scripts.md             # 更新发布与受影响包脚本清单
docs/testing.md             # 更新根级测试文件清单
.agents/skills/release/SKILL.md                 # 更新为 Changesets 发版跟踪流程
.agents/skills/release/scripts/wait-npm-version.ts # 改从 scripts/affected.ts 导入 resolvePackageDir
.agents/skills/speckit-worktree-finish/SKILL.md # 更新交付清单使用 `pnpm changeset:add` 生成 `.changeset/*.md`
```

## Function Boundaries & Testability

| 模块 | 纯函数 / 确定性边界 (`[Unit: Function I/O]`) | 薄 I/O / 外部适配层 |
| --- | --- | --- |
| `scripts/affected.ts` | `computeAffected`、`parseChangesetFrontmatter`、`formatGitHubSummary`、`resolvePackageDir`（基于临时目录或仓库路径） | `readGitChangedFiles`、写入 `--summary-file`、CLI `main()` |
| `scripts/add-changeset.ts` | `parsePackageBumpSpec`、`sanitizeChangesetSlug`、`formatChangesetMarkdown`、`buildChangesetPlan` | 写入 `.changeset/<slug>.md`、CLI `main()` |
| `scripts/changeset-publish.ts` | `sortPublishOrder`（私有包过滤、Kahn 拓扑排序、环检测、公开依赖私有拦截）、`assertResolvedTarballManifest`、`planPublishTargets`（注入 `isPublishedFn`）、`isSupportedNpmVersion` | 调用 `pnpm build` / `full-check` / `pnpm pack` / `tar` / `npm publish` / `pnpm changeset tag`、临时目录清理 |
| `scripts/publish-guard.ts` | `isVersionPublished`（注入 `fetchImpl`） | CLI `main()` |

- **依赖归属**：`@changesets/cli` 仅用于根级版本管理与打标，归属于根 `package.json` 的 `devDependencies` 并经根 `pnpm-workspace.yaml` `catalog:` 管理，不进入任何子包运行产物。

## Real-Device Verification Plan

- 本次变更不涉及任何插件包宿主运行逻辑、前端 UI、工具注册、配置 Schema 或宿主依赖版本变更，因此不要求四重隔离真机测试（`[Real-Device: DSH]` 不适用）。
- 交付验证以根级与全仓 `pnpm full-check`、`pnpm changeset status` 及 `quickstart.md` 中的隔离演练为准。

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --- | --- | --- |
| Principle III：交付前不再手写 `packages/<pkg>/CHANGELOG.md`，改为维护根 `.changeset/*.md` 并由 `changeset version` 自动生成各包 `CHANGELOG.md` | 用户明确要求全面切换至 Changesets 体系，减少手工维护变更日志负担并实现多包联动升版与自动 Release Notes | 保留手工编辑 `packages/<pkg>/CHANGELOG.md` 与 `changelogs/` 归档会与 Changesets 的自动 `CHANGELOG.md` 生成直接冲突，造成双轨维护与格式分裂 |
