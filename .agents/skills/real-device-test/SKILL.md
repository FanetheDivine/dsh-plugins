---
name: real-device-test
description: 在真实 DSH 宿主上端到端测试 monorepo 中指定插件包。
---

# real-device-test

测试分层见 [testing.md](../../../docs/testing.md)，四重隔离硬约束见 `.specify/constitution.md` 原则 II。本 skill 统一提供隔离环境搭建、GUI 启停、插件安装与会话操作基础能力；各包在 `packages/<pkg>/rdt/` 独立维护环境定制与具体测试操作，并通过每轮独立的状态文件 `<RDT_RUN_ROOT>/rdt-state.json` 串联各阶段脚本与并发执行。

## 基础脚本与包专属脚本分工

| 层级 | 路径 | 职责 |
| --- | --- | --- |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/rdt-lib.ts` | 隔离不变量校验、状态文件读写、版本与包解析 |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/plugin-ops.ts` | 创建隔离 profile、安装插件、写入 `cordis.patch.yml` 与默认预设补丁 |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/register-workspace.ts` | 创建并向隔离 profile 注册仓库外专用 `test-workspace` |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/session-ops.ts` | 启动隔离宿主、创建指定预设会话、调用任意单/多工具与连续多 step 回合、读写事件、热更新配置 |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/browser-ops.ts` | 统一 Playwright 启停、弹窗/工作区/预设切换、插件详情页与配置页导航、工具卡片展开与结果落盘 |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/mock-directive.ts` / `mock-provider.ts` | 无网络 mock 模型、单/多工具并行、单 turn 连续多 step（`MOCK_STEP`）与错误注入（`MOCK_ERROR`） |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/setup-env.ts` | 按 `--pkg <pkg>` 搭建隔离环境并调用包内 `rdt/env-config.ts` |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/gui-up.ts` / `gui-down.ts` | 启停与清理隔离 GUI（支持 `--profile`、`--state`、`--port`、`--restart`、`--clean`） |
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

- `<pkg>` 支持短目录名（`practical-tool-bundle`、`skill-folder`、`better-mcp`、`meta-tools`、`lark-bridge`、`template`）或完整包名。
- 记下输出的 `profile`（`<PROFILE>`）与正斜杠格式的 `stateFile`（`<STATE_FILE>`）。默认目录通过 `--profile <PROFILE>` 串联后续命令；使用自定义 `--state` 或 `RDT_RUN_ROOT` 时通过正斜杠 `--state "<STATE_FILE>"` 或 `RDT_STATE_FILE` 指定。

## 阶段 2：后端用例

```sh
node .agents/skills/real-device-test/scripts/run-test.ts --profile <PROFILE>
```

结果写入 `<profileDir>/results.json`，全通退出码为 0。各包后端用例明细见对应 `packages/<pkg>/rdt/cases.md`。

## 阶段 3：启动隔离 GUI 并执行浏览器用例

```sh
node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/browser-test.ts --profile <PROFILE>
```

结果写入 `<profileDir>/browser-results.json`，截图写入 `<profileDir>/shots/`。各包浏览器用例明细见对应 `packages/<pkg>/rdt/cases.md`。

- `gui-up.ts` 在同 `<PROFILE>`（或 `<STATE_FILE>`）对应的隔离 GUI 健康存活时默认复用原实例与原 `guiUrl`；需指定期望端口时传 `--port <端口>`，强制重启传 `--restart`。
- 后端与浏览器用例全部通过后，MUST 保留隔离 GUI 运行，向用户提供访问 URL（取自 `gui-up.ts` 输出或 `<STATE_FILE>` 中的 `guiUrl`）、`<STATE_FILE>` 路径与阶段 4 清理命令供用户审查。
- 用例失败时先排查修复并重跑，或按需停止清理，仅将全部通过的隔离 GUI 交付用户审查。

## 阶段 4：用户确认后停止隔离 GUI 并清理

用户确认审查完成或要求回收环境后执行：

```sh
node .agents/skills/real-device-test/scripts/gui-down.ts --profile <PROFILE> --clean
```

- 除 `gui-down.ts` 与 `gui-up.ts --restart` 外，其余脚本默认保持隔离 GUI 运行。
- `gui-down.ts` 按状态文件与 `gui.pid` 精确停止本次测试 GUI 进程树并清理 `gui.pid`；传入 `--clean` 时在校验隔离不变量后删除整个隔离运行目录。
- 需要先保留报告与截图时，先不带 `--clean` 停止 GUI，复制完产物后再带 `--clean` 清理。

## 控制模型响应（内联指令）

隔离真机测试中的 `mock` 模型支持在用户消息文本开头（允许前导空白）通过内联指令控制**下一个 turn**，无需修改 `mock-provider.ts` 或重启隔离 GUI：

- `MOCK_TEXT:<文本>`：下一个 turn 原样返回 `<文本>`（支持多行），内容为空白时返回错误提示。
- `MOCK_TOOL:<工具名> [JSON对象]`：在当前 step 调用指定工具（省略参数默认 `{}`，支持多行 JSON 对象）；连续多行在同一 step 内并行调用多个工具。
- `MOCK_ERROR:<消息>`：以 `finish: error` 结束本 turn。
- `MOCK_STEP`（独占行）：在同一 turn 内分隔连续多个 step，每步按顺序推进并校验当步最新工具列表（例如第 1 步调用 `mcp_manage` 激活服务器，第 2 步立即调用刚出现的 MCP 工具）；全部工具步完成后自动汇总最近一步工具结果。

校验与反馈规则：

- `MOCK_TOOL:` 中任意一条缺少工具名、JSON 语法非法或参数为非对象 JSON 时，原子拒绝整条指令并返回可读错误文本。
- `MOCK_TOOL:` 中任意目标工具未注册或已禁用时，原子拒绝整条指令并返回 `mock：工具不可用 (<工具名>)`。
- 下一轮输入普通消息恢复默认回复 `mock：已收到`。

## 迭代与排障

- 修改 `packages/<pkg>/src/` 后，保持隔离 GUI 运行并执行 `pnpm --filter <pkg-name> build` 或 `pnpm --filter <pkg-name> dev`，后端与前端自动 HMR 热替换。
- 构建完成后复用原 `<PROFILE>` 直接重跑 `browser-test.ts --profile <PROFILE>`，原 GUI 进程与 `guiUrl` 保持不变。
- 修改 `mock-provider.ts`、`mock-directive.ts` 或包内自定义 mock provider 后，运行 `node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE> --restart`，并在验证通过后向用户提供新的 `guiUrl`。
- 通用排障见 [pitfalls.md](references/pitfalls.md)，通用用例推导与报告模板见 [cases.md](references/cases.md)；各包专属用例与排错见 `packages/<pkg>/rdt/cases.md` 与 `packages/<pkg>/rdt/pitfalls.md`。

## 可选环境变量与状态文件

`<RDT_RUN_ROOT>/rdt-state.json` 在各步骤间传递隔离路径、profile 名、目标包信息与 GUI 连接信息。常用可选覆盖环境变量如下：

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `RDT_STATE_FILE` | 无 | 缺省 `--profile` 与 `--state` 时的状态 JSON 路径；自定义目录推荐使用正斜杠 `--state` |
| `RDT_HOST_CACHE` | `<tmpdir>/dsh-rdt-host` | 隔离同版本 `@deepseek-ai/dsh` 安装缓存目录 |
| `RDT_RUN_ROOT` | `<tmpdir>/dsh-rdt-runs/<profile>` | 本轮隔离运行根目录，存放 `dsh-home`、`test-workspace` 与 `rdt-state.json` |
| `RDT_DSH_VERSION` | 由根 `pnpm-workspace.yaml` 与目标包依赖自动解析 | 显式校验目标宿主版本，与锁定版本不符时报错 |
| `RDT_GUI_PORT` | `0` | 期望 GUI 端口；为 `0` 或端口被占用时由系统自动分配空闲端口 |
| `RDT_GUI_WAIT` | `90` | 等待 GUI 启动的秒数 |
| `RDT_SHOTS` | `<profileDir>/shots` | 截图目录 |
| `RDT_HEADLESS` | 无头 | 设为 `0` 时显示浏览器 |
| `RDT_KEEPALIVE` | 无 | 设为 `1` 时 `run-test.ts` 结束后保留运行时 |
