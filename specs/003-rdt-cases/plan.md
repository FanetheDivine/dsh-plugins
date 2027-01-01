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
packages/
├── better-mcp/rdt/
│   ├── env-config.ts        # 配置 agent-preset-registry (default: standard, legacyEnabled: true)
│   └── run-test.ts          # 修复 B5 Turn 边界断言
├── template/rdt/
│   ├── env-config.ts        # 配置 agent-preset-registry (default: standard, legacyEnabled: true)
│   └── browser-test.ts      # C2/C4/C5 适配 0.4.1 插件详情页
└── meta-tools/rdt/
    ├── env-config.ts        # 移除未知 prefix 键，配置合法插件行与 agent-preset-registry
    ├── run-test.ts          # 重写为 dsh-plugin-meta-tools 后端真机用例 A1, B1-B6
    └── browser-test.ts      # 重写为 dsh-plugin-meta-tools 浏览器真机用例 C1-C5
```

**Structure Decision**: 直接在三个受影响包的现有 `rdt/` 目录中就地更新脚本，沿用共享基础设施 `.agents/skills/real-device-test/scripts/`，不引入新目录或新公共依赖。

## Complexity Tracking

无宪章违规项。
