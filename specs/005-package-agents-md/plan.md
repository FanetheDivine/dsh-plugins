# Implementation Plan: 补齐全仓子包 AGENTS.md 并调整组合包规则归属

**Branch**: `docs/005-package-agents-md` | **Date**: 2027-01-01 | **Spec**: [spec.md](./spec.md)

## Summary

将原 `packages/practical-tool-bundle/AGENTS.md` 中的「工具变更性能与引用稳定」升格为根总宪章 `.specify/constitution.md` 的原则 VIII，「宿主 glob 与 grep 的替换」移入根开发文档 `docs/development.md` 并同步更新全仓 4 处引用；随后为全部 6 个插件子包补齐精简版 `packages/<pkg>/AGENTS.md`，同步根 `AGENTS.md`、`docs/template-conversion.md` 与 `packages/lark-bridge/docs/change-categories.md` 链接，并通过根级文档一致性单测固化验收标准。

## Technical Context

**Language/Version**: Markdown 文档 + Node.js >= 24 / TypeScript 7（根级 Vitest 单测）

**Primary Dependencies**: Vitest（根级 `tests/package-agents-docs.test.ts`）、Biome

**Storage**: N/A（纯仓库跟踪文档与单测文件）

**Testing**: `pnpm check:root`、`pnpm --filter dsh-plugin-practical-tool-bundle full-check`

**Target Platform**: 跨平台（Windows / macOS / Linux Git 仓库与 DSH 分层 `AGENTS.md` 加载器）

**Project Type**: pnpm Monorepo 文档架构与工程规范

**Performance Goals**: 根级文档校验单测执行时间 < 100ms

**Constraints**: 单一事实源（宪章原则 III）、仅使用仓库内相对路径或公网 URL（原则 V）、不进入任意 npm 发布 tarball、严格遵循根 `AGENTS.md` 写作规范

**Scale/Scope**: 6 个插件子包 + 4 份根文档/宪章 + 4 处引用点 + 1 份根级校验单测

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原则 | 检查结论 | 说明 |
| --- | --- | --- |
| I. 宿主依赖版本 | 通过（不涉及） | 不修改任何 `package.json` 或 `pnpm-workspace.yaml` 依赖版本 |
| II. 测试原则 | 通过 | 新增根级自封闭单测 `tests/package-agents-docs.test.ts` 覆盖全部文档契约；无前端或通信逻辑变更，不适用隔离真机测试 |
| III. 文档结构 | 通过 | 严格落实单一事实源：通用原则归 `.specify/constitution.md`，升级核对归 `docs/development.md`，包级简介与索引归 `packages/<pkg>/AGENTS.md` |
| IV. 质量门禁 | 通过 | 交付前执行 `pnpm check:root` 与受注释改动影响的 `pnpm --filter dsh-plugin-practical-tool-bundle full-check` |
| V. 公开引用 | 通过 | 全部链接均为仓库内相对路径，不含本机绝对路径或私有 URL |
| VI. 前端 UI 风格 | 通过（不涉及） | 不涉及前端界面变更 |
| VII. 脚本规范 | 通过（不涉及） | 不新增或修改 CLI 脚本 |
| VIII. 工具变更性能与引用稳定（本次升格） | 通过 | 完整保留全部 6 项硬性子条款（事件合批、自写入屏蔽、引用稳定、快照完整、原始定义、验证覆盖） |

**函数边界与验证清单**：

- `tests/package-agents-docs.test.ts`：纯文件扫描与 Markdown 相对链接解析校验，验证 6 包 `AGENTS.md` 存在性、包内 `README.md`/`docs/*.md`/`rdt/*.md` 100% 索引覆盖、全部相对链接目标文件存在、零通用章节重复、宪章原则 VIII 存在、`docs/development.md` 含宿主 `glob`/`grep` 核对步骤，以及全仓零旧「原则 IX」残留。
- 隔离真机场景：不适用（仅文档、宪章与 2 处注释更新，无运行时行为变化）。

## Project Structure

### Documentation (this feature)

```text
specs/005-package-agents-md/
├── spec.md              # 规格文档
├── research.md          # 仓库调研与技术决策
├── plan.md              # 本实现计划
├── quickstart.md        # 验证步骤
└── tasks.md             # 分阶段任务清单
```

### Source Code (repository root)

```text
.specify/
└── constitution.md                              # 升格原则 VIII「工具变更性能与引用稳定」(v6.0.0)
AGENTS.md                                        # 同步包表与子包 AGENTS.md 索引说明
docs/
├── development.md                               # 依赖升级节收入「宿主 glob 与 grep 的替换」核对步骤
└── template-conversion.md                       # 新增子包清单加入更新 AGENTS.md 步骤
packages/
├── practical-tool-bundle/
│   ├── AGENTS.md                                # 重构为精简版：5 行总览 + 文档索引（不再重复原则正文）
│   ├── docs/how-it-works.md                     # 更新原则 IX 引用 -> docs/development.md
│   ├── docs/known-risks.md                      # 更新原则 IX 引用 -> docs/development.md
│   ├── src/better-search/index.ts               # 更新文件顶注释引用 -> docs/development.md
│   └── rdt/browser-test.ts                      # 更新 E11 注释引用 -> docs/development.md
├── skill-folder/AGENTS.md                       # 新增精简版子包 AGENTS.md
├── better-mcp/AGENTS.md                         # 新增精简版子包 AGENTS.md
├── meta-tools/AGENTS.md                         # 新增精简版子包 AGENTS.md（含 .d.ts 契约）
├── lark-bridge/
│   ├── AGENTS.md                                # 新增精简版子包 AGENTS.md（含 workspace:* 契约）
│   └── docs/change-categories.md                # 修正 ../AGENTS.md#开发流程 -> ../../../AGENTS.md#开发流程
└── template/AGENTS.md                           # 新增精简版子包 AGENTS.md（含 private 脚手架说明）
tests/
└── package-agents-docs.test.ts                  # 根级文档结构与链接一致性回归测试
```

**Structure Decision**: 沿用既有 Monorepo 根/子包分层结构；不引入 `data-model.md` 与 `contracts/`（无数据模型或外部接口变更）。

## Complexity Tracking

无宪章违规项。
