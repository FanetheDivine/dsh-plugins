# Implementation Plan: 更新真机测试用例适配 DSH 0.4.1-alpha.1

**Branch**: `fix/003-rdt-cases` | **Date**: 2027-01-01 | **Spec**: [spec.md](./spec.md)

## Summary

更新 `packages/better-mcp/rdt/`、`packages/template/rdt/` 与 `packages/meta-tools/rdt/` 的隔离真机测试脚本，使其完全适配 `@deepseek-ai/dsh@0.4.1-alpha.1` 的默认 PTC 会话模式、新版插件详情页交互以及各插件当前真实配置与行为契约。

## Technical Context

**Language/Version**: TypeScript（Node.js >= 24.9 原生执行 `.ts`，`tsconfig.scripts.json` `nodenext` + `erasableSyntaxOnly: true`）

**Primary Dependencies**: `playwright`、`@deepseek-ai/dsh@0.4.1-alpha.1`（隔离宿主缓存）、仓库共享真机脚本 `.agents/skills/real-device-test/scripts/rdt-lib.ts`

**Storage**: 隔离临时目录 `rdt-state.json`、`cordis.patch.yml`、`results.json`、`browser-results.json`、`shots/*.png`

**Testing**: 根级 `pnpm check:root`、受影响包 `full-check`、隔离真机 `setup-env.ts` / `run-test.ts` / `gui-up.ts` / `browser-test.ts`

**Target Platform**: Windows / POSIX 本地 Node 24+ 与本地 Chrome（Playwright `channel: 'chrome'`）

**Project Type**: pnpm Monorepo 真机端到端测试套件

**Performance Goals**: 单包隔离后端用例与浏览器用例稳定无超时通过，避免并发竞争引入非确定性抖动

**Constraints**: 严格满足四重隔离（独立宿主版本、独立 `DSH_HOME`、独立 profile、独立测试工作区位于仓库外）；禁止修改插件业务源码与主工作区

**Scale/Scope**: 3 个插件包的 `rdt/` 目录，共 6 个脚本文件

## Constitution Check

| 原则 | 核对结果 | 说明 |
| --- | --- | --- |
| I. 宿主依赖版本 | 通过 | 不变更 `pnpm-workspace.yaml` 与 `package.json` 依赖，真机使用锁定的 `0.4.1-alpha.1` |
| II. 测试原则 | 通过 | 仅更新 Large 层真机用例；全部路径与操作封闭在隔离临时目录内，测试结束后可复现幂等 |
| III. 文档结构 | 通过 | 变更限定在 `packages/<pkg>/rdt/` 与 `specs/003-rdt-cases/` |
| IV. 质量门禁 | 通过 | 交付前通过 `pnpm check:root`、受影响包 `full-check` 与三个包的完整隔离真机回归 |
| V. 公开引用 | 通过 | 全部跟踪文件仅使用仓库内相对路径 |
| VI. 前端 UI 风格 | 不适用 | 本次不修改插件前端 UI 源码 |
| VII. 脚本规范与输出克制 | 通过 | 遵循 `docs/scripts.md`、`tsconfig.scripts.json` 与 Biome 规范 |
| VIII. 包专属约束 | 不适用 | 本次不涉及 `packages/practical-tool-bundle` 源码改动 |

### 隔离真机验证场景清单

| 插件包 | 后端场景 | 浏览器场景 |
| --- | --- | --- |
| `better-mcp` | A1 装载一致、B1 volatile 挂载、B2 lazy 可见性与 Turn 结束重置、B3 未知键校验、B4 `MOCK_TEXT`、B5 新会话首轮 `MOCK_TOOL` 并行与原子拦截 | C1 侧栏直达配置页、C2 新增 `gui_demo` 持久化、C3 切传统/标准模式调用 `mcp_manage` 与 `gui_demo`、C4 删除清理、C5 控制台零报错 |
| `template` | A1 装载一致、B1–B7 原有 8 项回归全通 | C1 切传统/标准模式调用 `demo_echo` 与工具卡片、C2 插件详情页启用开关、C3 前端示例行交互、C4 插件详情页改前缀保存并切传统/标准模式验证热重载、C5 空白前缀拦截并恢复、C6 控制台零报错 |
| `meta-tools` | A1 装载一致、B1 默认元工具调用（`workspace_list`/`list_models`/`list_presets`/`session_list`）、B2 隔离目录工作区增改删闭环、B3 volatile 开关热重载不重启、B4 严格配置校验（未知键与半配模型）及恢复、B5 `MOCK_TEXT`、B6 `MOCK_TOOL` 多工具并行与原子拦截 | C1 切传统/标准模式调用 `workspace_list` 与工具卡片、C2 插件详情页启用开关、C3 行配置页默认模型/预设选择器与三组 14 个开关渲染、C4 切换 `workspace_list` 开关保存写入 `cordis.patch.yml` 并还原、C5 控制台零报错 |

## Project Structure

### Documentation (this feature)

```text
specs/003-rdt-cases/
├── spec.md
├── research.md
├── plan.md
├── quickstart.md
└── tasks.md
```

### Source Code (repository root)

```text
.agents/skills/real-device-test/
├── SKILL.md                     # 同步更新通用库、preset 配置与 MOCK_STEP 多步说明
└── scripts/
    ├── mock-directive.ts        # 扩展 MOCK_STEP 多步、MOCK_ERROR、formatMock* 构造器与 turn 边界推进
    ├── mock-provider.ts         # 支持 finish-error 响应计划，复用新多步规划
    ├── plugin-ops.ts            # 支持 defaultPreset / legacyPresetsEnabled 统一生成 agent-preset-registry 补丁
    ├── setup-env.ts             # 透传 defaultPreset / legacyPresetsEnabled
    ├── session-ops.ts           # 修复 0.4.1 preset 挂载，补充 runToolTurn / runStepsTurn / parseRdtCliArgs / createRdtTestRunner
    └── browser-ops.ts           # 新增通用浏览器辅助库（启动、导航、详情页、配置页、预设切换、工具卡片展开）

tests/
└── rdt-mock-directive.test.ts   # 扩展覆盖多 step、并行多工具、动态工具变化、MOCK_ERROR、Turn 边界与构造器单测

packages/
├── better-mcp/rdt/
│   ├── env-config.ts            # 使用 defaultPreset: 'standard'，移除自定义 mockProviderPath
│   ├── mock-provider.ts         # 删除冗余自定义 mock-provider，改由通用 MOCK_STEP 承担
│   ├── run-test.ts              # 迁移至 session-ops.ts + runStepsTurn / runToolTurn
│   └── browser-test.ts          # 迁移至 browser-ops.ts + MOCK_STEP 多步验证 C3
├── meta-tools/rdt/
│   ├── env-config.ts            # 使用 defaultPreset: 'standard'
│   ├── run-test.ts              # 迁移至 session-ops.ts + runToolTurn / runStepsTurn
│   └── browser-test.ts          # 迁移至 browser-ops.ts
├── template/rdt/
│   ├── env-config.ts            # 使用 defaultPreset: 'standard'
│   ├── run-test.ts              # 迁移至 session-ops.ts
│   └── browser-test.ts          # 迁移至 browser-ops.ts
├── skill-folder/rdt/
│   └── run-test.ts              # 迁移至 session-ops.ts 的 createSession({ preset: 'standard' })
└── practical-tool-bundle/rdt/
    ├── env-config.ts            # 使用 defaultPreset: 'standard'
    └── mock-provider.ts         # 兼容通用多步指令与 finish-error 计划
```

### 函数边界清单（I-001）

| 函数 | 正常路径 | 边界与错误分支 |
| --- | --- | --- |
| `parseMockDirective` | 单行/多行 `MOCK_TEXT`、单/多行 `MOCK_TOOL`、含 `MOCK_STEP` 的多步编排、`MOCK_ERROR` | 空文本、空 step（首/中/尾多余 `MOCK_STEP`）、缺工具名、非法 JSON、非对象 JSON、混合合法与非法步骤原子报错、普通消息返回 `null` |
| `planMockResponse` | Step 0/1/N 顺序推进、单步并行多工具、后续步动态读取最新 `tools`（如 `mcp_manage active` 后新工具出现）、`MOCK_TEXT` 提前终止、`MOCK_ERROR` 返回 `finish-error`、步数耗尽后汇总工具结果 | 上一 turn 与当前 turn 隔离（避免旧指令泄露）、宿主追加 `<system-reminder>` 上下文消息隔离、某步工具缺失原子拦截、多步中含 `user` 目录更新消息不打断当前 turn |
| `formatMockToolCall` / `formatMockStep` / `formatMockTurn` | 构造单工具、多工具并行 step 与多 step 文本指令，可被 `parseMockDirective` 无损往返解析 | 空工具名报错、空调用列表报错、空步骤列表报错、非法文本报错 |
| `hasInlineDirectiveTurn` | 首步、多步中间（含多轮 assistant + tool + catalog user 消息）均准确识别为内联指令 turn | 上一 turn 为内联指令、本 turn 为普通消息或自定义标记回合时返回 `false` |
| `buildPresetRegistryPatchLines` | 按 `defaultPreset` / `legacyPresetsEnabled` 生成合法 `agent-preset-registry` YAML 行 | 未配置时不输出冗余行、`defaultPreset === 'standard'` 时默认启用 `legacyEnabled: true` |

**Structure Decision**: 通用能力集中维护于 `.agents/skills/real-device-test/scripts/` 并由根 `tests/` 覆盖纯逻辑单测；各包 `rdt/` 仅保留该包业务用例与专属环境配置。

## Complexity Tracking

无宪章违规项。
