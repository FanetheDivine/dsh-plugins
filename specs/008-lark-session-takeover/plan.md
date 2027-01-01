# Implementation Plan: lark-bridge 会话接管入口与视觉标识

**Branch**: `feat/008-lark-session-takeover` | **Date**: 2027-01-02 | **Spec**: [spec.md](./spec.md)

**Note**: Filled in by `/speckit-plan`.

## Summary

在 `lark-super-agent` 行内新增会话接管的静默操作入口与变化日志：服务端注册状态与操作路由，菜单和 `/manage` 斜杠命令通过浏览器端调用切换接管状态，取消接管与接管都不唤醒调度会话，只写入调度工作区变化日志并在下一次调度会话 `agent/pre-step` 注入。浏览器根据状态接口门控入口，并为被接管会话的侧栏标题注入蓝色加粗样式。

## Technical Context

**Language/Version**: TypeScript (Node.js >= 24.9.0, pnpm 11 workspace)
**Affected Packages**: `packages/lark-bridge` 的 `lark-super-agent` 行与其客户端入口
**Primary Dependencies**: 现有 `@deepseek-ai/*` 宿主依赖经 `catalog:` 提供；客户端以结构化最小接口注入 `contextMenus` 与 `commandUi`，不新增依赖
**Build & Quality**: tsdown, Biome, TypeScript (`pnpm check` / `pnpm full-check`)
**Testing**: Vitest (`test:code` / `test:dist` / `test:root`) + 隔离 DSH `real-device-test` (`--pkg lark-bridge`)
**Target Platform**: DSH Host (Node.js) 与 Web GUI Client (`dist/client.js`)
**Constraints**: 全部新功能随 `lark-super-agent` 行启用与停用；用户可见文案中英文键集一致；沿用回环同源路由保护；不改变既有 `session_manage` 工具立即补发上报行为；不新增宿主依赖版本声明

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Gate | Status | Notes |
| --- | --- | --- |
| Principle I (宿主依赖版本) | PASS | 不新增 `@deepseek-ai/*` 依赖或 catalog 条目 |
| Principle II (测试原则) | PASS | 纯逻辑 Node 单测覆盖控制器、日志与错误映射；真实 UI 交互纳入隔离真机用例 |
| Principle III (文档结构与规范) | PASS | 更新 `README.md`、`docs/how-it-works.md`、`docs/dispatch-signals.md`、`docs/known-risks.md`、`rdt/cases.md` 与 changeset |
| Principle IV (质量门禁) | PASS | 受影响包执行 `full-check`，构建保持压缩且无 `.d.ts` 出厂产物 |
| Principle V (公开引用与敏感信息) | PASS | 规格与文档仅使用仓库相对路径；路由不返回内部诊断与凭据 |
| Principle VI (前端 UI 与国际化) | PASS | 文案进入 `src/client/locales.ts` 且中英文键集一致；样式复用 `--dsw-alias-link` 令牌与宿主菜单、命令服务 |
| Principle VII (脚本规范与输出克制) | PASS | 不新增独立脚本 |
| Principle VIII (工具变更性能与引用稳定) | PASS / N/A | 不调整工具影子或工具限制 |
| Package `AGENTS.md` Constraints | PASS | 遵循 `packages/lark-bridge/AGENTS.md` 的文档索引与真机验证流程 |

## Project Structure

### Documentation (this feature)

```text
specs/008-lark-session-takeover/
├── spec.md
├── research.md
├── issues.md
├── plan.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── session-control-http.md
│   └── session-change-notice.md
└── tasks.md
```

### Source Code (monorepo paths)

```text
packages/lark-bridge/
├── src/
│   ├── lark-super-agent/
│   │   ├── index.ts                 # 注册可选 webServer 路由
│   │   ├── service.ts               # 界面操作、状态快照、静默变化记录
│   │   ├── api.ts                   # 服务接口扩展
│   │   ├── session-control-contract.ts  # 路由路径、请求/响应与错误码类型
│   │   ├── session-changes.ts       # 变化日志读写与注入块
│   │   ├── routes.ts                # 状态与操作路由
│   │   └── managed/task-log-injector.ts # 注入并清理 session_change
│   ├── sa-dispatch/prompt.ts        # 调度提示词说明 session_change
│   └── client/
│       ├── index.ts                 # 启动控制器、样式与入口安装
│       ├── locales.ts               # 中英文文案
│       └── lark-super-agent/
│           ├── session-status-controller.ts
│           ├── session-control-api.ts
│           ├── session-control.ts   # 动作执行、错误映射、Toast
│           ├── session-menu.ts      # contextMenus 贡献
│           ├── session-command.ts   # /manage 命令贡献
│           ├── session-style.ts     # 侧栏标题样式注入
│           └── session-ui-logic.ts  # 纯判定与映射函数
├── tests/                           # 服务、日志、路由、控制器、提示词测试
├── docs/                            # how-it-works / dispatch-signals / known-risks
├── rdt/                             # 后端与浏览器真机用例
└── README.md
```

## Function Boundaries & Testability

- `[Unit: Function I/O]` `session-changes.ts`：变化记录校验、追加、读取、按标识删除与注入块生成，使用隔离临时目录与固定时钟测试。
- `[Unit: Function I/O]` `service.ts` 的 `applySessionAction`、`sessionControlStatus` 与共享任务接管内部逻辑：纯状态转换与错误码，使用假 `sessionController`、假工作区注册表与临时台账测试。
- `[Unit: Function I/O]` `lark-super-agent/routes.ts`：请求校验、响应投影、来源校验与错误码映射，使用假服务器与请求对象测试。
- `[Unit: Function I/O]` `task-log-injector.ts`：扫描已注入标记、组合任务快照、归档通知与 `session_change` 块并清理记录。
- `[Unit: Function I/O]` 客户端 `session-status-controller.ts`、`session-ui-logic.ts`、`session-control.ts`：通过注入 `fetch`、控制器与翻译函数测试快照规范化、轮询、禁用降级、状态选择与错误本地化。
- `[Real-Device: DSH]` `session-menu.ts`、`session-command.ts`、`session-style.ts` 与 DOM 样式命中：通过隔离真机浏览器验证菜单、斜杠命令、Toast、标题样式与停用 `lark-super-agent` 行后的隐藏。
- 依赖归属：不新增运行依赖或开发依赖；客户端仅使用已有宿主服务与平台模块。

## Real-Device Verification Plan

- 必须执行隔离真机测试，命令为 `node .agents/skills/real-device-test/scripts/setup-env.ts --pkg lark-bridge --json`，随后运行 `run-test.ts` 与 `browser-test.ts`。
- `packages/lark-bridge/rdt/cases.md` 新增/扩展用例：
  - 后端：状态与操作路由返回稳定结果；界面接管与取消接管不调用立即投递；变化记录跨取消接管保留并在调度会话下一次 `pre-step` 注入一次。
  - 浏览器：侧栏会话行菜单与头部更多菜单显示「接管会话」/「取消接管」并切换状态；`/manage` 命令名称为「接管」、描述为「由调度会话接管此会话，或取消接管」；被接管会话标题蓝色加粗并随取消接管恢复；停用 `lark-super-agent` 行后入口与样式消失。
- 人工验证提供隔离 GUI、验证会话与可粘贴的 `/manage` 操作说明；完成后按 skill 清理。

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

无宪法违规。
