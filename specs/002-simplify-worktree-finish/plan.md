# Implementation Plan: 精简 `speckit-worktree-finish` Skill 文档

**Branch**: `docs/002-simplify-worktree-finish` | **Date**: 2027-01-01 | **Spec**: [spec.md](./spec.md)

## Summary

重写 `.agents/skills/speckit-worktree-finish/SKILL.md`，将 `wait-pr-checks.ts` 与 `wait-pr-merge.ts` 的重复令牌处理合并为单一共享表格，移除未使用的 `FEATURE_DIR` 变量与重复的 `MAIN_WORKTREE` 解释，收紧措辞至 65 行以内，并将 `CHANGELOG.md` 路径对齐至受影响包的 `packages/<pkg>/CHANGELOG.md`。完整保留全部 6 个收尾脚本、退出码分支、10 类轮询令牌与安全禁令。

## Technical Context

**Language/Version**: Markdown（YAML frontmatter + 英文指令，与全仓库 `speckit-*` skill 一致）

**Primary Dependencies**: 无新增依赖；继续引用 `.specify/scripts/` 下现有 6 个原生 TypeScript 脚本（Node.js >= 24.9）与 `gh` CLI

**Storage**: N/A

**Testing**: `pnpm check:root`（Biome lint + 根级 TypeScript 校验 + 根级 Vitest 单元测试）、`pnpm affected -- --base origin/main` 及文档逐项清单核对

**Target Platform**: DSH 宿主（`.agents/skills/` 项目级 skill 发现与加载）

**Project Type**: 仓库级 Spec Kit skill 文档

**Performance Goals**: N/A

**Constraints**: 仅使用仓库相对路径与公网 URL；全部脚本调用写作 `node .specify/scripts/<name>.ts`；零行为回退

**Scale/Scope**: 单文件变更（`.agents/skills/speckit-worktree-finish/SKILL.md`），不涉及任何插件包源码或测试代码

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原则 | 检查结论 | 说明 |
| --- | --- | --- |
| I. 宿主依赖版本 | 适用性无 | 不涉及任何依赖或 `pnpm-workspace.yaml` 变更 |
| II. 测试原则 | 通过 | 无函数逻辑变更，不新增运行时函数边界；通过 `pnpm check:root` 校验根级门禁；无前端或 HTTP 通信变更，不适用隔离真机验证 |
| III. 文档结构 | 通过 | 仅更新归属 skill 文档；`docs/development.md` 仅链接引用，无需同步 |
| IV. 质量门禁 | 通过 | 根级 `.agents/` 变更通过 `pnpm check:root` 与 `pnpm format` 校验 |
| V. 公开引用 | 通过 | 全部路径均为仓库相对路径，无本机绝对路径或私有 URL |
| VI. 前端 UI 风格 | 适用性无 | 无前端 UI 变更 |
| VII. 脚本规范与输出克制 | 通过 | 全部 6 个脚本命令示例保持 `node .specify/scripts/<name>.ts` 写法，不引入 `--watch` 等非克制命令 |
| VIII. 包专属约束 | 适用性无 | 未触及任何插件包 |

Phase 1 设计完成后复核：全部条款通过，无违例项。

## Project Structure

### Documentation (this feature)

```text
specs/002-simplify-worktree-finish/
├── spec.md              # Feature specification (/speckit-specify)
├── research.md          # Exploration & technical decisions (/speckit-specify, /speckit-plan)
├── plan.md              # This file (/speckit-plan)
├── quickstart.md        # Validation steps (/speckit-plan)
└── tasks.md             # Task breakdown (/speckit-tasks)
```

### Target Files (repository root)

```text
.agents/skills/speckit-worktree-finish/
└── SKILL.md             # 唯一修改的目标文件
```

**Structure Decision**: 本次变更仅涉及单个 skill 文档，无需新增 `data-model.md` 或 `contracts/`。

## Complexity Tracking

无宪章违例项。
