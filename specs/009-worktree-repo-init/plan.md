# Implementation Plan: Worktree 仓库初始化指引与命令约定

**Branch**: `chore/009-worktree-repo-init` | **Date**: 2027-01-02 | **Spec**: [spec.md](./spec.md)

**Note**: Filled in by `/speckit-plan`.

## Summary

在根 `AGENTS.md` 的 `## 常用命令` 节声明本仓库的初始化命令（`仓库初始化：pnpm i`），并在 `.agents/skills/speckit-worktree-create/SKILL.md` 中新增独立的「初始化仓库」步骤，将通用工作流步骤与仓库专属初始化动作解耦，确保新建 worktree 在进入 `/speckit-specify` 与后续开发校验前完成初始化。

## Technical Context

**Language/Version**: Markdown 文档与 Spec Kit skill 指引（仓库校验环境为 Node.js >= 24.9.0, pnpm 11 workspace）
**Affected Packages**: `root`（`AGENTS.md`、`.agents/skills/speckit-worktree-create/SKILL.md`）
**Primary Dependencies**: `none`
**Build & Quality**: Biome（`pnpm format`、`pnpm lint`）、TypeScript（`pnpm check:root`）、Vitest 根级测试（`tests/package-agents-docs.test.ts`）
**Testing**: Vitest 根级测试套件（`pnpm check:root`）
**Target Platform**: 跨平台仓库工作流（Windows / macOS / Linux）
**Constraints**: 遵循 L0 单向文档层级约束、零断链、零本机绝对路径、纯流程文档变更不新增 `.changeset/*.md`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Gate | Status | Notes |
| --- | --- | --- |
| Principle I (宿主依赖版本) | N/A | 无依赖版本或 `package.json` / `pnpm-workspace.yaml` 变更 |
| Principle II (测试原则) | PASS | 由现有根级文档守护测试 `tests/package-agents-docs.test.ts` 验证链接完整性与层级约束，不编写测静态文案字面值的单测 |
| Principle III (文档结构与规范) | PASS | `AGENTS.md` 仅新增常用命令条目，不添加指向 `.agents/skills/` 的链接；纯仓库流程与文档变更不添加 `.changeset/*.md` |
| Principle IV (质量门禁) | PASS | 通过 `pnpm affected -- --base origin/main`、`pnpm check:root`（及全仓 `pnpm full-check`）门禁验证 |
| Principle V (公开引用与敏感信息) | PASS | 全部文件仅使用仓库相对路径，不含本机绝对路径或敏感信息 |
| Principle VI (前端 UI 与国际化) | N/A | 无前端 UI 或 locale 资源变更 |
| Principle VII (脚本规范与输出克制) | N/A | 不新增或修改 `.ts` 脚本 |
| Principle VIII (工具变更性能与引用稳定) | N/A | 无工具注册或会话工具变更 |
| Package `AGENTS.md` Constraints | N/A | 不涉及任何 `packages/*` 子包 |

## Project Structure

### Documentation (this feature)

```text
specs/009-worktree-repo-init/
├── spec.md              # Feature specification (/speckit-specify)
├── research.md          # Exploration & technical decisions (/speckit-specify, /speckit-plan)
├── plan.md              # This file (/speckit-plan)
├── quickstart.md        # Runnable verification steps
└── tasks.md             # Phase-ordered executable tasks (/speckit-tasks)
```

### Source Code (monorepo paths)

```text
AGENTS.md                                       # 根入口文档（## 常用命令）
.agents/skills/speckit-worktree-create/SKILL.md # Worktree 创建 skill 指引
```

## Function Boundaries & Testability

- 本次变更不涉及运行时 TypeScript 函数或新增第三方依赖，依赖归属为 `none`。
- 验证边界为文档结构与链接卫生静态校验（`tests/package-agents-docs.test.ts`）、全仓格式与 lint（Biome）以及 `pnpm affected` 范围判定。

## Real-Device Verification Plan

- 不需要隔离 DSH 真机测试（`real-device-test`）：本次变更仅涉及根 `AGENTS.md` 与 `.agents/skills/speckit-worktree-create/SKILL.md`，不改动任何插件包的宿主逻辑、前端 UI、工具注册、配置或依赖。

## Complexity Tracking

无宪章偏离项。
