# Implementation Plan: 统一审查与重构六合一仓库文档、Spec Kit 与 Skills

**Branch**: `docs/006-unify-docs-speckit` | **Date**: 2027-01-01 | **Spec**: [spec.md](./spec.md)

## Summary

对照六个独立源仓库与当前 monorepo 的审计结果，重构全仓文档体系、宪章、Spec Kit 模板与 skills、发布与真机测试 skills 及根配置：找齐六仓全部内容与流程、抽离公共部分到根级、建立严格单向无环的静态文档层级、清除静态文档历史对比措辞与过期版本号、将变更期硬约束独立收口至自包含宪章 `v7.0.0`，并通过自动化根级守护单测与全仓 `pnpm full-check` 验收入库。

## Technical Context

**Language/Version**: TypeScript（Node.js >= 24.9.0，原生运行可擦除语法 `.ts` 脚本）、Markdown

**Primary Dependencies**: Node.js 内置模块（`node:fs`、`node:path`、`node:url`）、Vitest 4、Biome 2、TypeScript 7、pnpm 11 workspace

**Storage**: N/A（仓库内静态 Markdown、配置与脚本文件）

**Testing**: Vitest 单元测试（`pnpm check:root`、`pnpm full-check`）

**Target Platform**: 跨平台（Windows PowerShell/CMD/Git Bash、macOS、Linux）

**Project Type**: pnpm monorepo（6 个 DSH 插件包 + 根文档/Spec Kit/Skills/脚本）

**Constraints**: 严格单向文档引用 DAG；静态文档零历史对比与零过期版本号；宪章零外部 `docs/` 链接与零单包路径硬编码；公开引用原则 V（零本机绝对路径）；脚本仅依赖 `node:*` 且输出克制

**Scale/Scope**: 根 `AGENTS.md`、7 份根 `docs/*.md`、`.specify/constitution.md`、5 份 `.specify/templates/*`、13 个 `.agents/skills/*`、6 个子包文档与 `rdt/*.md`（共 45+ 份 Markdown）、2 个脚本、2 处源码/RDT 注释、根 `.gitignore` / `tsconfig.scripts.json` 及根级守护单测

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **原则 I（宿主依赖版本）**: 通过。本次不新增或升级第三方与 `@deepseek-ai/*` 依赖。
- **原则 II（测试原则）**: 通过。所有脚本逻辑调整（`scripts/release-archive.ts`、`wait-npm-version.ts`）与文档层级规则校验（`tests/package-agents-docs.test.ts`）均通过纯 Node 函数边界单测覆盖；不涉及前端 UI/DOM/宿主装载/HTTP 通信/工具注册变更，无需隔离真机测试。
- **原则 III（文档结构）**: 通过。本次即按新单向层级与静态/宪章解耦标准重构文档并更新宪章原则 III。
- **原则 IV（质量门禁）**: 通过。交付前执行 `pnpm check:root` 与全仓 `pnpm full-check`（因涉及根配置与多包文档/注释改动）。
- **原则 V（公开引用）**: 通过。所有提交文件仅使用仓库相对路径与公网 URL，修复 `better-mcp/README.md` 旧独立仓库 URL，零本机绝对路径。
- **原则 VI（前端 UI 风格）**: 不适用（不涉及前端 UI 代码改动）。
- **原则 VII（脚本规范与输出克制）**: 通过。`scripts/release-archive.ts` 与 `.agents/skills/release/scripts/wait-npm-version.ts` 保持可擦除 TypeScript、`node:*` 零外部依赖、单行克制输出与 `tsconfig.scripts.json` 类型检查。
- **原则 VIII（工具变更性能与引用稳定）**: 不适用（不改动运行时工具注册代码；仅调整 `packages/practical-tool-bundle/src/better-search/index.ts` 与 `rdt/browser-test.ts` 注释并执行对应包 `full-check`）。
- **受影响子包 `AGENTS.md` 核对**: 通过。6 个子包的 `AGENTS.md` 全部同步精简为单向向下索引，并保留各自专属契约（`practical-tool-bundle` 5 行功能与中文标题、`meta-tools` `.d.ts` 与 14 工具契约、`lark-bridge` `workspace:*` 与不携带 `lark-cli`、`template` `private: true` 与示例维护）。

### 函数边界清单

| 文件 | 目标函数 / 测试边界 | 覆盖场景 |
| --- | --- | --- |
| `scripts/release-archive.ts` | `planArchive(changelog, version, date)` | `# Changelog` 下直接条目、前导 `## Unreleased` 剥离（含大小写与空白）、仅含空 `## Unreleased` 返回空正文不生成归档文件、空文档与模板幂等 |
| `.agents/skills/release/scripts/wait-npm-version.ts` | `resolveTarget(args, repoRoot)`（导出供单测） | 传 `--pkg` 解析目标包与版本、传 `--package`+`--version` 显式覆盖、未传 `--pkg` 回退无版本根包时返回含 `--pkg` 引导的明确错误 |
| `tests/package-agents-docs.test.ts` | 静态文档层级与完整性守护校验函数 | 全仓相对链接与锚点解析、L0/L1a/L1b/L2 严格单向引用检查、宪章零 `docs/` 链接与零单包路径检查、6 包 `rdt/cases.md` 与文档索引 100% 覆盖、零旧仓库 URL / 零过期版本 / 零 Windows 路径 |

### 隔离真机场景

不适用（`[Real-Device: DSH]` 无前端 UI、DOM、宿主装载、工具注册或 HTTP 通信代码变更）。

## Project Structure

### Documentation (this feature)

```text
specs/006-unify-docs-speckit/
├── spec.md              # 需求规格
├── research.md          # 六仓审计发现与技术决策
├── plan.md              # 本实施方案
├── quickstart.md        # 端到端验证步骤
└── tasks.md             # 分阶段任务清单
```

### Source Code (repository root)

```text
AGENTS.md                                        # L0 根入口（补全禁用句式、issue 示例、敏感信息检查、rdt 索引）
.gitignore                                       # 补齐 .env*、coverage/ 等忽略项
tsconfig.scripts.json                            # 纳入 packages/*/{tsdown,vitest}.config.ts
.specify/
├── constitution.md                              # 自包含变更期宪章 v7.0.0（零 docs 链接、零单包路径、零重复阶段表）
└── templates/                                   # spec / plan / tasks 模板 monorepo 适配
.agents/skills/
├── speckit-*/SKILL.md                           # 11 个 Spec Kit skill 全量 monorepo 适配
├── release/
│   ├── SKILL.md                                 # Trusted Publishing 排障、<pkg> vs <dir>、CHANGELOG 约定
│   └── scripts/wait-npm-version.ts              # 缺 --pkg 报错引导
└── real-device-test/
    ├── SKILL.md                                 # 补齐环境变量表、CLI 参数、register-workspace、重启/留档规则
    └── references/{cases,pitfalls}.md           # 清除模板残留、修复 --pkg、去单仓命令
docs/                                            # L1a 根静态事实文档（零 MUST 门禁、零上层/宪章/skill 链接）
├── development.md
├── testing.md
├── documentation.md
├── scripts.md
├── i18n.md
├── known-risks.md                               # 新增：收口全仓公共插件与 monorepo 已知风险
└── template-conversion.md
packages/<pkg>/                                  # 全部 6 个插件子包
├── AGENTS.md                                    # L1b 子包入口（仅向下索引本包文件，零反向引用）
├── README.md                                    # 修正 better-mcp 截图 URL、meta-tools 开发节、template 私有徽标
├── tsdown.config.ts                             # 清理过时 build:types 注释
├── docs/*.md                                    # L2 纯包专属静态事实文档（去公共重复、去历史对比、零反向/死链）
└── rdt/{cases,pitfalls}.md                      # L2 纯包专属真机用例（全 6 包补齐）与专属排障
scripts/release-archive.ts                       # 兼容剥离可选 ## Unreleased 标题
tests/
├── package-agents-docs.test.ts                  # 升级为全仓静态文档层级、零死链与防回退守护单测
├── release-scripts.test.ts                      # 补充 wait-npm-version 缺 --pkg 报错与 release-archive 边界单测
└── script-utils.test.ts                         # 补充 planArchive 处理 ## Unreleased 边界单测
```

**Structure Decision**: 沿用现有 monorepo 根 + 6 个 `packages/<pkg>/` 结构，新增根 `docs/known-risks.md` 收口公共风险，为 `packages/meta-tools/rdt/` 与 `packages/template/rdt/` 补齐 `cases.md`，并移除单仓残留 `packages/lark-bridge/docs/change-categories.md`。

## Complexity Tracking

无宪章违规偏离。
