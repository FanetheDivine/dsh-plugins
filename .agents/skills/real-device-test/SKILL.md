---
name: real-device-test
description: 在真实 DSH 宿主上端到端测试 monorepo 中指定插件包。
---

# real-device-test

测试分层与四重隔离硬约束见 [testing.md](../../../docs/testing.md)。本 skill 统一提供隔离环境搭建、GUI 启停、插件安装与会话操作基础能力；各包在 `packages/<pkg>/rdt/` 独立维护环境定制与具体测试操作。

## 基础脚本与包专属脚本分工

| 层级 | 路径 | 职责 |
| --- | --- | --- |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/rdt-lib.ts` | 隔离不变量校验、状态文件读写、版本与包解析 |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/plugin-ops.ts` | 创建隔离 profile、安装插件、写入 `cordis.patch.yml` 与默认预设补丁 |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/session-ops.ts` | 启动隔离宿主、创建指定预设会话、调用任意单/多工具与连续多 step 回合、读写事件、热更新配置 |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/browser-ops.ts` | 统一 Playwright 启停、弹窗/工作区/预设切换、0.4.1 插件详情页与配置页导航、工具卡片展开与结果落盘 |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/mock-directive.ts` / `mock-provider.ts` | 无网络 mock 模型、单/多工具并行、单 turn 连续多 step（`MOCK_STEP`）与错误注入（`MOCK_ERROR`） |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/setup-env.ts` | 按 `--pkg <pkg>` 搭建隔离环境并调用包内 `rdt/env-config.ts` |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/gui-up.ts` / `gui-down.ts` | 启停与清理隔离 GUI |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/run-test.ts` / `browser-test.ts` | 按状态文件分发到目标包的 `rdt/run-test.ts` / `rdt/browser-test.ts` |
| 各包专属脚本 | `packages/<pkg>/rdt/env-config.ts` | 声明该包环境差异（profile 模式、`defaultPreset`、前置插件、`cordis.patch.yml`、`extraEnv`、工作区样本、自定义 mock provider） |
| 各包专属脚本 | `packages/<pkg>/rdt/run-test.ts` | 该包具体后端真机用例 |
| 各包专属脚本 | `packages/<pkg>/rdt/browser-test.ts` | 该包具体前端浏览器用例 |

## 阶段 0：准备

1. 对目标包（及上游依赖）执行 `pnpm --filter <pkg-name>... full-check`，确保 `dist/` 新鲜且源码与产物检查全通。
2. 确认本机已安装 Chrome。Playwright 默认以 `channel: 'chrome'` 启动浏览器。

## 阶段 1：搭建完全隔离环境

```sh
node .agents/skills/real-device-test/scripts/setup-env.ts --pkg <pkg> --json
```

`<pkg>` 支持短目录名（如 `practical-tool-bundle`、`skill-folder`、`better-mcp`、`meta-tools`、`lark-bridge`、`template`）或完整包名。记下输出的 `profile`（`<PROFILE>`）与正斜杠格式的 `stateFile`（`<STATE_FILE>`）。

## 阶段 2：后端用例

```sh
node .agents/skills/real-device-test/scripts/run-test.ts --profile <PROFILE>
```

结果写入 `<profileDir>/results.json`，全通退出码为 0。

## 阶段 3：启动隔离 GUI 并执行浏览器用例

```sh
node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/browser-test.ts --profile <PROFILE>
```

结果写入 `<profileDir>/browser-results.json`，截图写入 `<profileDir>/shots/`。

- `gui-up.ts` 在同 `<PROFILE>` 对应的隔离 GUI 健康存活时默认复用原实例与原 `guiUrl`，强制重启传 `--restart`。
- 后端与浏览器用例全部通过后，MUST 保留隔离 GUI 运行，向用户提供访问 URL、`<STATE_FILE>` 路径与阶段 4 清理命令供用户审查。

## 阶段 4：用户确认后停止隔离 GUI 并清理

```sh
node .agents/skills/real-device-test/scripts/gui-down.ts --profile <PROFILE> --clean
```

## 控制模型响应（内联指令）

隔离真机测试中的 `mock` 模型支持通过用户输入控制下一个 turn：

- `MOCK_TEXT:<文本>`：原样返回 `<文本>` 并结束本 turn。
- `MOCK_TOOL:<工具名> [JSON对象]`：在当前 step 调用指定工具；连续多行在同一 step 内并行调用多个工具，全部基于当步最新 `tools` 列表做原子可用性校验。
- `MOCK_ERROR:<消息>`：以 `finish: error` 结束本 turn。
- `MOCK_STEP`（独占行）：在同一 turn 内分隔连续多个 step，每步按顺序推进并校验当步最新工具列表（例如第 1 步调用 `mcp_manage` 激活服务器，第 2 步立即调用刚出现的 MCP 工具）；全部工具步完成后自动汇总最近一步工具结果。
- 下一轮输入普通消息恢复默认回复 `mock：已收到`。

## 迭代与排障

- 修改 `packages/<pkg>/src/` 后，保持隔离 GUI 运行并执行 `pnpm --filter <pkg-name> build` 或 `pnpm --filter <pkg-name> dev`，后端与前端自动 HMR 热替换。
- 构建完成后复用原 `<PROFILE>` 重跑 `browser-test.ts --profile <PROFILE>`。
- 常见宿主漂移与排障方法见 [pitfalls.md](references/pitfalls.md)，通用用例推导见 [cases.md](references/cases.md)；各包专属用例与排错说明见 `packages/<pkg>/rdt/cases.md` 与 `packages/<pkg>/rdt/pitfalls.md`（若存在）。
