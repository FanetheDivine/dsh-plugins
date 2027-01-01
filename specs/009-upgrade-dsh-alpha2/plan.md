# Implementation Plan: 升级 DSH 版本到 0.4.1-alpha.2

**Branch**: `chore/009-upgrade-dsh-alpha2` | **Date**: 2027-01-01 | **Spec**: [spec.md](./spec.md)

## Summary

将全仓 `@deepseek-ai/dsh-*` 及配套 `@deepseek-ai/cordis`、`@deepseek-ai/cordis-plugin-*`、`@deepseek-ai/cosmokit`、`@deepseek-ai/schemastery` 统一升级至 `0.4.1-alpha.2` 版本矩阵；按官方升级指南完成 `fiber.await()` → `fiber.settle()`、`fiber.uid` → `fiber.id` 迁移与 `session-modes`/`sidebar-text-preview` 事实同步；将全部 6 个插件包的浏览器 `PLATFORM_MODULES` 对齐目标版本宿主冻结模块表；清理过时前端兼容分支并更新公开包待发布 `CHANGELOG.md`。

## Technical Context

**Language/Version**: TypeScript (Node.js >= 24.9.0, pnpm 11 workspace)
**Affected Packages**: `root`, `packages/practical-tool-bundle`, `packages/skill-folder`, `packages/better-mcp`, `packages/meta-tools`, `packages/lark-bridge`, `packages/template`
**Primary Dependencies**: `@deepseek-ai/dsh-*@0.4.1-alpha.2`, `@deepseek-ai/cordis@~4.3.1-alpha.3`, `@deepseek-ai/cordis-plugin-{group,include,loader}@~1.3.1-alpha.3`, `@deepseek-ai/cosmokit@1.11.1-alpha.3`, `@deepseek-ai/schemastery@~3.21.1-alpha.3`（经根 `pnpm-workspace.yaml` `catalog:` 管理）
**Build & Quality**: tsdown, Biome, TypeScript (`pnpm peers check`, `pnpm dedupe --check`, `pnpm full-check`)
**Testing**: Vitest (`test:root`, `test:code`, `test:dist`) + 针对 `@deepseek-ai/dsh@0.4.1-alpha.2` 的隔离真机测试提醒
**Target Platform**: DSH Host (Node.js) and Web GUI Client (`dist/client*.js`)
**Constraints**: 全仓 `@deepseek-ai/*` 单版本解析且 peer 完整；`minimumReleaseAgeExclude` 与 `pnpm-lock.yaml` 零漂移；`practical-tool-bundle` 保留 `betterSearch`、`session-sweeper` 批量删除与 `sidebar-file-tools` 完整编辑增强；静态文档遵守单向引用且无硬编码精确版本号。

## Constitution Check

*GATE: Checked against `.specify/constitution.md` (v7.0.1) and all 6 packages' `AGENTS.md`.*

| Gate | Status | Notes |
| --- | --- | --- |
| Principle I (宿主依赖版本) | PASS | 统一升级 `catalog:`、`minimumReleaseAgeExclude`、`peerDependencies` 与 `pnpm-lock.yaml`；完成全部升级指南迁移与 `PLATFORM_MODULES` 对齐；经评估保留 `session-sweeper` 与 `sidebar-file-tools` 现状并记录于Complexity Tracking 与 `known-risks.md` |
| Principle II (测试原则) | PASS | 为新增 `settleFiber` 编写纯输入输出单测；运行全仓 `pnpm full-check`；交付前明确提醒针对 `0.4.1-alpha.2` 执行隔离真机测试 |
| Principle III (文档结构与规范) | PASS | 同步修正 `known-risks.md`、`template/rdt/cases.md` 与公开包 `CHANGELOG.md` 待发布条目，保持单向引用且不硬编码版本号 |
| Principle IV (质量门禁) | PASS | 根级配置与锁文件变更必须通过全仓 `pnpm full-check`、`pnpm peers check` 与 `pnpm dedupe --check` |
| Principle V (公开引用与敏感信息) | PASS | 全部提交文件仅含公网 URL 与仓库相对路径，不含本机路径或凭据 |
| Principle VI (前端 UI 与国际化) | PASS | 仅清理过时兼容分支与对齐 `PLATFORM_MODULES`，无新增界面文案或视觉偏离 |
| Principle VII (脚本规范与输出克制) | PASS | 仅将 RDT `.ts` 脚本中废弃 `fiber.uid` 替换为 `fiber.id`，纳入全仓 `typecheck` 与 `lint` |
| Principle VIII (工具变更性能与引用稳定) | PASS | `agent-optimization` 仅替换子插件挂载等待调用 `settleFiber`，保持事件合批、自写入屏蔽与引用稳定不变 |
| Package `AGENTS.md` Constraints | PASS | 已核对全部 6 个包的 `AGENTS.md`、`known-risks.md` 升级核对项与下游依赖（`lark-bridge` 依赖 `meta-tools`） |

## Project Structure

### Documentation (this feature)

```text
specs/009-upgrade-dsh-alpha2/
├── spec.md              # Feature specification
├── research.md          # Exploration & technical decisions
├── plan.md              # This file
├── quickstart.md        # Runnable verification steps
└── tasks.md             # Phase-ordered executable tasks
```

### Source Code (monorepo paths)

```text
pnpm-workspace.yaml                                              # catalog & minimumReleaseAgeExclude
pnpm-lock.yaml                                                   # lockfile
packages/practical-tool-bundle/
├── package.json                                                 # peerDependencies
├── tsdown.config.ts                                             # PLATFORM_MODULES
├── src/fiber-settle.ts                                          # NEW: settleFiber helper
├── src/widgets/index.ts                                         # fiber.await -> settleFiber
├── src/experience-optimization/index.ts                         # fiber.await -> settleFiber
├── src/agent-optimization/index.ts                              # fiber.await -> settleFiber
├── src/client/sweeper.tsx                                       # remove <0.2.2 state === 'ready' fallback
├── tests/fiber-settle.test.ts                                   # NEW: unit tests for settleFiber
├── docs/known-risks.md                                          # remove cordis/text refs, document sweeper perf
└── CHANGELOG.md                                                 # unreleased entry
packages/lark-bridge/
├── tsdown.config.ts                                             # PLATFORM_MODULES
├── tests/support/standard-preset.yml                            # sync 0.4.1-alpha.2 standard preset snapshot
└── CHANGELOG.md                                                 # unreleased entry
packages/meta-tools/
├── tsdown.config.ts                                             # PLATFORM_MODULES
├── rdt/run-test.ts                                              # fiber.uid -> fiber.id
└── CHANGELOG.md                                                 # unreleased entry
packages/better-mcp/
├── tsdown.config.ts                                             # PLATFORM_MODULES
├── rdt/run-test.ts                                              # fiber.uid -> fiber.id
└── CHANGELOG.md                                                 # unreleased entry
packages/skill-folder/
├── tsdown.config.ts                                             # PLATFORM_MODULES
└── CHANGELOG.md                                                 # unreleased entry
packages/template/
├── tsdown.config.ts                                             # PLATFORM_MODULES
├── rdt/run-test.ts                                              # fiber.uid -> fiber.id
└── rdt/cases.md                                                 # fiber.uid -> fiber.id
```

## Function Boundaries & Testability

- **Pure / deterministic core (`[Unit: Function I/O]`)**:
  - `settleFiber(fiber)`（`packages/practical-tool-bundle/src/fiber-settle.ts`）：接收最小 `SettleableFiber` 接口，确定性处理 `ACTIVE`、`PENDING`、`FAILED`、`DISPOSED` 与无 `settle` 方法边界；由 `packages/practical-tool-bundle/tests/fiber-settle.test.ts` 覆盖。
  - `listReady(snapshot)`（`packages/practical-tool-bundle/src/client/sweeper.tsx`）：仅检查 `snapshot.phase === 'ready'`；由 `packages/practical-tool-bundle/tests/sweeper-client.test.ts`（现有测试）覆盖。
  - 根依赖一致性断言：`tests/dependency-versions.test.ts` 与 `tests/package-agents-docs.test.ts` 自动验证版本矩阵、`minimumReleaseAgeExclude` 与文档规范。
- **Thin host/client adapters & bundles (`[Real-Device: DSH]`)**:
  - 各包 `tsdown.config.ts` 的 `PLATFORM_MODULES` 与打包边界通过各包 `test:dist` 校验。
  - RDT 脚本中的 `entry.fiber.id` 热重载断言在真实 DSH `0.4.1-alpha.2` 宿主进程中验证。
- **Dependency Ownership**:
  - 本次无新增第三方依赖；全部 `@deepseek-ai/*` 宿主依赖通过根 `pnpm-workspace.yaml` `catalog:` 声明在各包 `devDependencies`（以及 `practical-tool-bundle` 的 `peerDependencies`），保持宿主构建 `neverBundle: true`。

## Real-Device Verification Plan

本变更涉及 `@deepseek-ai/dsh` 版本升级至 `0.4.1-alpha.2`、RDT 脚本 `fiber.id` 迁移与 6 个包的 `PLATFORM_MODULES` 更新。交付前须提醒用户针对 `@deepseek-ai/dsh@0.4.1-alpha.2` 执行隔离真机测试：

- `packages/practical-tool-bundle`：`node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json`，重点覆盖 `betterSearch`（E10/E11）、多功能行热重载（`widgets` / `experience-optimization` / `agent-optimization`）、`sidebar-file-tools` 编辑器在宿主原生编辑启用下的兼容性与清理会话面板。
- `packages/meta-tools`、`packages/better-mcp`、`packages/template`：验证 `entry.fiber.id` 热重载不重启断言及配置页/模型选择器加载。
- `packages/skill-folder`、`packages/lark-bridge`：验证 `0.4.1-alpha.2` 宿主装载、模型选择器与预设装配。

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --- | --- | --- |
| Principle I（暂不将 `session-sweeper` 切换至 `workspaceRegistry.deleteSession` 与暂不将 `sidebar-file-tools` 切换至 `code.viewer`） | 用户明确要求保持批量清理性能与现有编辑器增强，且已在 `research.md` 完成源码级评估 | `workspaceRegistry.deleteSession` 无批量 API、逐个调用为 $O(M \times N)$ 磁盘全扫；`code.viewer` 黑盒不暴露实时文本与选区 API，直接替换会丢失未保存草稿富预览、独立 Diff Tab、选区统计与 `Ctrl+/` 注释切换 |
