# Implementation Plan: 将仓库目录 `.dsh/` 重命名为 `.agents/`

**Branch**: `chore/001-rename-dsh-to-agents` | **Date**: 2027-01-01 | **Spec**: [spec.md](./spec.md)

## Summary

通过 `git mv .dsh .agents` 将仓库根目录下的 `.dsh/` 重命名为 `.agents/`，完整保留 28 个文件与 8 个 CLI 脚本的 `100755` 可执行位；随后同步更新根级配置（`tsconfig.scripts.json`、`scripts/affected.ts`）、根级单测、`.agents/skills/` 内部脚本与文档、全部 6 个插件包的 `rdt/`、`tests/package-pack.test.ts` 与 `docs/`，以及根级文档与 `.specify/worktree-config.yml`，同时保持所有宿主机 `~/.dsh` 运行时引用与宿主技能优先级注释不变。

## Technical Context

**Language/Version**: TypeScript（Node.js >= 24.9.0，原生可擦除语法 `.ts` 脚本；全仓 `tsconfig.base.json` 严格模式）

**Primary Dependencies**: `pnpm` 11 workspace、`typescript`、`@biomejs/biome`、`vitest`（根级与 `.agents/skills/release/scripts/` 仅依赖 `node:*` 内置模块）

**Storage**: N/A（仅仓库文件系统与 Git 索引）

**Testing**: `vitest`（根级 `pnpm test:root` 与各包 `pnpm test:code` / `test:dist`）、`tsc`、`biome`、`pnpm full-check` 及 CLI `--help` 烟测

**Target Platform**: Windows、macOS、Linux（跨平台 Node 24 CLI 与 Monorepo 开发环境）

**Project Type**: pnpm Monorepo（根工作区 + 6 个插件包）

**Performance Goals**: 无新增运行时开销；`pnpm full-check` 在正常耗时内全量通过

**Constraints**: 保留 8 个 CLI 脚本 `100755` 权限位与 LF 行尾；不得改动宿主机 `~/.dsh` 路径与任何插件 `src/` 运行时行为

**Scale/Scope**: 移动 28 个文件（`.dsh/` -> `.agents/`），更新约 58 个配置、脚本、测试与文档文件

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原则 | 检查结果 | 说明 |
| --- | --- | --- |
| I. 宿主依赖版本 | PASS（不适用） | 不修改 `pnpm-workspace.yaml`、`package.json` 依赖或 `tsdown.config.ts`。 |
| II. 测试原则 | PASS | 在 `tests/affected.test.ts` 为 `computeAffected` 补充 `.agents/` 路径前缀纯函数单测；更新 `tests/rdt-isolation.test.ts`、`tests/rdt-mock-directive.test.ts` 与 6 个包的 `tests/package-pack.test.ts`；全部测试保持自封闭、纯 Node 单进程输入输出断言，不依赖宿主机 `~/.dsh`。 |
| III. 文档结构 | PASS | 同步更新 `AGENTS.md`、`README.md`、`docs/{development,scripts,testing}.md`、`.specify/worktree-config.yml`、`.agents/skills/` 文档与各包 `docs/` / `rdt/` 文档，保持路径与链接一致。 |
| IV. 质量门禁 | PASS | 涉及根级配置与全部 6 个包，交付前运行全仓 `pnpm full-check` 并验证退出码为 0。 |
| V. 公开引用 | PASS | 全部文件仅使用仓库内相对路径，无本机绝对路径或私有 URL。 |
| VI. 前端 UI 风格 | PASS（不适用） | 无前端 UI 变更。 |
| VII. 脚本规范与输出克制 | PASS | `.agents/skills/` 下全部 CLI 脚本保持原生可擦除 `.ts`、`#!/usr/bin/env node`、LF 行尾、`100755` 权限位与 `node .agents/skills/...` 用法输出；`release/scripts/` 保持仅依赖 `node:*`。 |
| VIII. 包专属约束 | PASS | 已核对 `packages/practical-tool-bundle/AGENTS.md`：本次改动不触及工具影子注册、事件合批或宿主 `glob`/`grep` 替换逻辑，`src/claude-skills/provider.ts` 注释保持原样。 |

### 函数边界清单与验证矩阵

| 模块 / 函数 | 变更点 | 验证层与用例 |
| --- | --- | --- |
| `scripts/affected.ts` `computeAffected` | `ROOT_TRIGGER_PREFIXES` 中 `.dsh/` 更新为 `.agents/` | `[Unit: Function I/O]` `tests/affected.test.ts` 新增用例验证 `.agents/skills/...` 触发 `runRoot: true`、`allPackages: false`、`packages: []`，且旧路径规则不再误绑 `.dsh/` 专属前缀。 |
| `.agents/skills/real-device-test/scripts/rdt-lib.ts` | 错误提示文案中 `setup-env.ts` 路径更新为 `.agents/skills/...`；`~/.dsh` 隔离逻辑保持不变 | `[Unit: Function I/O]` `tests/rdt-isolation.test.ts` 更新导入路径并回归四重隔离、状态文件与安全清理断言。 |
| `.agents/skills/real-device-test/scripts/mock-directive.ts` | 随目录迁至 `.agents/skills/...` | `[Unit: Function I/O]` `tests/rdt-mock-directive.test.ts` 更新导入路径并回归全部指令解析断言。 |
| `.agents/skills/real-device-test/scripts/setup-env.ts` | `mock-provider.ts` 字符串重写目标与 CLI 输出提示更新为 `.agents/skills/...` | `pnpm typecheck:root`、`node .agents/skills/real-device-test/scripts/setup-env.ts --help` 与代码静态核对重写字面量与全部 6 个包 `rdt/mock-provider.ts` 导入路径严格一致。 |
| 6 个包 `tests/package-pack.test.ts` | `FORBIDDEN_PREFIXES` 中 `.dsh/` 更新为 `.agents/` | `[Medium]` 各包 `pnpm full-check` 执行 `npm pack --dry-run` 校验进出包边界。 |
| `.agents/skills/*/scripts/*.ts`（8 个可执行 CLI） | 用法说明与输出路径更新为 `.agents/skills/...` | `git ls-files --stage .agents` 核对 `100755` 权限位；逐个执行 `--help` 确认退出码 0 且输出 `.agents/skills/`。 |

- **隔离真机场景（`[Real-Device: DSH]`）**：本变更不涉及任何插件 `src/` 运行时代码、前端 UI、DOM、宿主装载逻辑或前后端 HTTP 通信，不触发前端/通信类隔离真机测试场景。

## Project Structure

### Documentation (this feature)

```text
specs/001-rename-dsh-to-agents/
├── spec.md              # Feature specification (/speckit-specify)
├── research.md          # Exploration & technical decisions (/speckit-specify, /speckit-plan)
├── plan.md              # This file (/speckit-plan)
├── quickstart.md        # End-to-end verification guide (/speckit-plan)
└── tasks.md             # Task breakdown (/speckit-tasks)
```

### Source Code (repository root)

```text
.agents/                             # 原 .dsh/（git mv 迁移）
└── skills/
    ├── real-device-test/
    │   ├── SKILL.md
    │   ├── references/{cases,pitfalls}.md
    │   └── scripts/*.ts
    ├── release/
    │   ├── SKILL.md
    │   └── scripts/{wait-ci-run,wait-npm-version}.ts
    └── speckit-*/SKILL.md
.specify/
└── worktree-config.yml              # 注释更新为 .agents/skills/
scripts/
└── affected.ts                      # ROOT_TRIGGER_PREFIXES: '.agents/'
tests/
├── affected.test.ts                 # 新增 .agents/ 触发用例
├── rdt-isolation.test.ts            # 更新导入路径
└── rdt-mock-directive.test.ts       # 更新导入路径
docs/
├── development.md
├── scripts.md
└── testing.md
packages/
├── better-mcp/{rdt/*,docs/known-risks.md,tests/package-pack.test.ts}
├── lark-bridge/{rdt/*,tests/package-pack.test.ts}
├── meta-tools/{rdt/*,docs/known-risks.md,tests/package-pack.test.ts}
├── practical-tool-bundle/{rdt/*,tests/package-pack.test.ts}
├── skill-folder/{rdt/*,docs/known-risks.md,tests/package-pack.test.ts}
└── template/{rdt/*,docs/{how-it-works,known-risks}.md,tests/package-pack.test.ts}
AGENTS.md
README.md
tsconfig.scripts.json                # include: '.agents/skills/*/scripts'
```

**Structure Decision**: 沿用现有 pnpm Monorepo 目录布局，仅将根级 `.dsh/` 迁为 `.agents/` 并同步全仓引用，不新增或移动其他目录。

## Complexity Tracking

无宪章违规项，无需偏离说明。
