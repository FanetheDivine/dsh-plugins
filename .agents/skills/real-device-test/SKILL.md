---
name: real-device-test
description: 在真实 DSH 宿主上端到端测试 monorepo 中指定插件包。
---

# real-device-test

测试分层见 [testing.md](../../../docs/testing.md)，四重隔离硬约束见 `.specify/constitution.md` 原则 II。本 skill 统一提供隔离环境搭建、GUI 启停、mock 模型热重载、插件安装与会话操作基础能力；各包在 `packages/<pkg>/rdt/` 独立维护环境定制与具体测试操作，并通过每轮独立的状态文件 `<RDT_RUN_ROOT>/rdt-state.json` 串联各阶段脚本与并发执行。

## 核心约束：复用 GUI 与热更新

同一需求的多轮真机验证 MUST 优先复用已有 `<PROFILE>` / `<STATE_FILE>` 与运行中的隔离 GUI，保持原进程号、端口、token 与 `guiUrl` 不变，让用户已打开的浏览器页签持续有效。

- 修改插件代码、前端资源或 mock 模型后，禁止重复执行 `setup-env.ts`、`gui-down.ts` 或 `gui-up.ts --restart`。
- `gui-up.ts --profile <PROFILE>` 在同轮隔离 GUI 健康存活时自动复用原实例并输出原 `guiUrl`。

| 改动范围 | 热更新方式 | 是否重启 GUI |
| --- | --- | --- |
| 插件源码、前端组件、样式与字典（`packages/<pkg>/src/`、`locale/`、`rows/`） | 运行 `pnpm --filter <pkg-name> build` 或保持 `pnpm --filter <pkg-name> dev`，由宿主 Cordis HMR 与前端轮询自动热更新 | 否 |
| `mock-provider.ts` 或 `mock-directive.ts` | 运行 `node .agents/skills/real-device-test/scripts/sync-mock.ts --profile <PROFILE>`，同步至 `<profileDir>/rdt-mock/` 并触发宿主 HMR 仅热重载 `rdt-mock` 模型插件 | 否，只重启 mock 模型 |
| `cordis.patch.yml` | 直接更新补丁文件，宿主 `watchConfig` 自动热重组合 | 否 |
| 进程级启动环境变量（`extraEnv`）、宿主版本变化或 GUI 进程崩溃不可达 | 运行 `node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE> --restart` 并告知用户新的 `guiUrl` | 是 |

## 基础脚本与包专属脚本分工

| 层级 | 路径 | 职责 |
| --- | --- | --- |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/rdt-lib.ts` | 隔离不变量校验、状态文件读写、版本与包解析 |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/plugin-ops.ts` | 创建隔离 profile、安装插件、同步 `rdt-mock`、写入 `cordis.patch.yml` 与默认预设补丁 |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/register-workspace.ts` | 创建并向隔离 profile 注册仓库外专用 `test-workspace` |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/session-ops.ts` | 启动隔离宿主、创建指定预设会话、调用任意单/多工具与连续多 step 回合、读写事件、热更新配置 |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/browser-ops.ts` | 统一 Playwright 启停、弹窗/工作区/预设切换、插件详情页与配置页导航、工具卡片展开与结果落盘 |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/mock-directive.ts` / `mock-provider.ts` | 无网络 mock 模型、单/多工具并行、单 turn 连续多 step（`MOCK_STEP`）与错误注入（`MOCK_ERROR`） |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/setup-env.ts` | 按 `--pkg <pkg>` 搭建隔离环境，将 mock 写入 `<profileDir>/rdt-mock/` 并纳入 `hmr.config.root` |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/sync-mock.ts` | 同步最新 mock 文件到 `<profileDir>/rdt-mock/`，触发 HMR 仅热重载 `rdt-mock` 插件而不重启 GUI |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/gui-up.ts` / `gui-down.ts` | 启停与清理隔离 GUI（支持 `--profile`、`--state`、`--port`、`--restart`、`--clean`） |
| 仓库共享基础脚本 | `.agents/skills/real-device-test/scripts/run-test.ts` / `browser-test.ts` | 按状态文件分发到目标包的 `rdt/run-test.ts` / `rdt/browser-test.ts` |
| 各包专属脚本 | `packages/<pkg>/rdt/env-config.ts` | 声明该包环境差异（profile 模式、`defaultPreset`、前置插件、`cordis.patch.yml`、`extraEnv`、工作区样本） |
| 各包专属脚本 | `packages/<pkg>/rdt/run-test.ts` | 该包具体后端真机用例 |
| 各包专属脚本 | `packages/<pkg>/rdt/browser-test.ts` | 该包具体前端浏览器用例 |

## 阶段 0：准备

1. 对目标包及上游依赖执行 `pnpm --filter <pkg-name>... full-check`，确保 `dist/` 新鲜且源码与产物检查全通。
2. 确认本机已安装 Chrome。Playwright 默认以 `channel: 'chrome'` 启动浏览器。

## 阶段 1：搭建完全隔离环境

已有可用 `<PROFILE>` 时跳过本阶段，直接复用原环境与热更新。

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

## 阶段 3：启动或复用隔离 GUI，后台执行浏览器用例并立即交付审查信息

1. 启动或复用隔离 GUI：

   ```sh
   node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE>
   ```

2. 将耗时较长的 `browser-test.ts` 作为**后台任务**启动，不阻塞等待其全部结束：

   ```sh
   node .agents/skills/real-device-test/scripts/browser-test.ts --profile <PROFILE>
   ```

3. 后台启动 `browser-test.ts` 后，MUST **立即**向用户交付以下信息，让用户无需等待全量浏览器用例跑完即可直接上手实测：
   - 隔离 GUI 访问 URL（取自 `gui-up.ts` 输出或 `<STATE_FILE>` 中的 `guiUrl`）。
   - `<PROFILE>` 与 `<STATE_FILE>` 路径。
   - 面向本次改动的人工验证指引（按下方「人工审查验证指引」提供验证会话或可粘贴命令）。
   - 后台 `browser-test.ts` 的运行状态与结果落盘路径（`<profileDir>/browser-results.json`、`<profileDir>/report.md`、`<profileDir>/shots/`）。
   - 阶段 4 清理命令。
4. 后台 `browser-test.ts` 结束后，向用户汇总通过与失败结果。存在失败项时，按「核心约束：复用 GUI 与热更新」原地构建热更新并复用原 `<PROFILE>` 重跑验证。

## 人工审查验证指引

交付隔离 GUI 时，按改动特性主动向用户提供对应的实测入口：

1. **可通过会话内容直接验证的功能**（如目录/文件链接打开重定向、Markdown 排版、工具卡片、侧栏交互）：
   - MUST 在隔离 GUI 侧栏主动保留或提供至少一个对应本次改动的验证会话。
   - 可直接保留对应测试用例生成的会话，并确保其排在清理会话用例之后或不被后续用例清除。
   - 在交付说明中写明侧栏会话标识与点击验证步骤。
2. **依赖实时过程态交互、无法仅靠静态会话反映的功能**（如手动中止运行中回合后再点击继续按钮）：
   - MUST 在交付说明中主动提供可直接复制粘贴到隔离 GUI 输入框的通用内联指令与逐步操作说明。
   - 涉及中途手动中断验证时，按当前会话可用 shell 主动提供 15 秒等待命令：
     - Windows（`pwsh`）：`MOCK_TOOL:pwsh {"command":"Start-Sleep -Seconds 15"}`
     - POSIX / Bash（`bash`）：`MOCK_TOOL:bash {"command":"sleep 15"}`
   - 指引用户发送后在运行期间点击「停止生成」，再验证后续继续或状态切换行为。

## 阶段 4：用户确认后停止隔离 GUI 并清理

用户确认审查完成或要求回收环境后执行：

```sh
node .agents/skills/real-device-test/scripts/gui-down.ts --profile <PROFILE> --clean
```

- 除 `gui-down.ts` 与 `gui-up.ts --restart` 外，其余脚本默认保持隔离 GUI 运行。
- `gui-down.ts` 按状态文件与 `gui.pid` 精确停止本次测试 GUI 进程树并清理 `gui.pid`；传入 `--clean` 时在校验隔离不变量后删除整个隔离运行目录。
- 需要先保留报告与截图时，先不带 `--clean` 停止 GUI，复制完产物后再带 `--clean` 清理。

## 控制模型响应（通用内联指令）

新增与修改真机测试用例 MUST 始终使用通用内联指令构造测试场景，禁止在 `mock-provider.ts` 中新增包专属触发标记。隔离真机测试中的 `mock` 模型支持在用户消息文本开头（允许前导空白）通过内联指令控制**下一个 turn**：

- `MOCK_TEXT:<文本>`：下一个 turn 原样返回 `<文本>`（支持多行），内容为空白时返回错误提示。
- `MOCK_TOOL:<工具名> [JSON对象]`：在当前 step 调用指定工具（省略参数默认 `{}`，支持多行 JSON 对象）；连续多行在同一 step 内并行调用多个工具。
- `MOCK_ERROR:<消息>`：以 `finish: error` 结束本 turn。
- `MOCK_STEP`（独占行）：在同一 turn 内分隔连续多个 step，每步按顺序推进并校验当步最新工具列表（例如第 1 步调用 `mcp_manage` 激活服务器，第 2 步立即调用刚出现的 MCP 工具，或第 1 步调用工具后第 2 步注入 `MOCK_ERROR:`）；全部工具步完成后自动汇总最近一步工具结果。

校验与反馈规则：

- `MOCK_TOOL:` 中任意一条缺少工具名、JSON 语法非法或参数为非对象 JSON 时，原子拒绝整条指令并返回可读错误文本。
- `MOCK_TOOL:` 中任意目标工具未注册或已禁用时，原子拒绝整条指令并返回 `mock：工具不可用 (<工具名>)`。
- 下一轮输入普通消息恢复默认回复 `mock：已收到`。

## 迭代与排障

- 修改 `packages/<pkg>/src/` 后，保持隔离 GUI 运行并执行 `pnpm --filter <pkg-name> build` 或 `pnpm --filter <pkg-name> dev`，后端与前端自动 HMR 热替换。
- 构建完成后复用原 `<PROFILE>` 直接重跑 `browser-test.ts --profile <PROFILE>`，原 GUI 进程与 `guiUrl` 保持不变。
- 修改 `mock-provider.ts` 或 `mock-directive.ts` 后，运行 `node .agents/skills/real-device-test/scripts/sync-mock.ts --profile <PROFILE>` 触发宿主 HMR 仅热重载 `rdt-mock` 模型插件，不重启 GUI。
- 通用排障见 [pitfalls.md](references/pitfalls.md)，通用用例推导与报告模板见 [cases.md](references/cases.md)；各包专属用例与排错见 `packages/<pkg>/rdt/cases.md` 与 `packages/<pkg>/rdt/pitfalls.md`。

## 可选环境变量与状态文件

`<RDT_RUN_ROOT>/rdt-state.json` 在各步骤间传递隔离路径、profile 名、目标包信息、mock 源路径与 GUI 连接信息。常用可选覆盖环境变量如下：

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
