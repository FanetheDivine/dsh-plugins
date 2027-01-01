# Feature Specification: 更新真机测试用例适配 DSH 0.4.1-alpha.1

**Feature Branch**: `fix/003-rdt-cases`

**Created**: 2027-01-01

**Status**: Draft

**Input**: User description: "更新用例"

**Affected Packages**:
- `packages/better-mcp`（`dsh-plugin-better-mcp`）
- `packages/template`（`dsh-plugin-template`）
- `packages/meta-tools`（`dsh-plugin-meta-tools`）

## User Scenarios & Testing *(mandatory)*

### User Story 1 - `better-mcp` 隔离真机测试全通 (Priority: P1)

维护者在隔离宿主 `@deepseek-ai/dsh@0.4.1-alpha.1` 上运行 `dsh-plugin-better-mcp` 的后端与浏览器真机测试，验证热更新挂载、懒加载可见性、内联控制指令与前端面板对话全链路均稳定通过。

**Why this priority**: `dsh-plugin-better-mcp` 是对外发布的核心插件包，其真机端到端用例用于门禁宿主升级与前后端回归。

**Independent Test**: 对 `better-mcp` 依次运行 `setup-env.ts`、`run-test.ts`、`gui-up.ts` 与 `browser-test.ts`，全部后端与浏览器用例退出码为 0。

**Acceptance Scenarios**:

1. `[Real-Device: DSH]` **Given** 隔离环境已装载 `dsh-plugin-better-mcp` 并配置 `lazy: false` 的本地 stdio `demo` 服务器，**When** 运行后端用例 B5 在会话首轮验证 `MOCK_TOOL` 多工具并行调用与含未注册工具 `missing_tool` 的原子拦截，**Then** 并行调用返回两条 `pong:` 结果，混合拦截仅报告 `missing_tool` 不可用且零工具结果新增。
2. `[Real-Device: DSH]` **Given** 隔离 GUI 已启动且 C2 已在面板新增 `gui_demo` 服务器，**When** 运行浏览器用例 C3 新建会话、切换到传统/标准模式并发送 `MCP_CASE:gui_demo:browser`，**Then** 模型调用 `mcp_manage` 激活 `gui_demo` 并调用 `mcp__gui_demo__ping_mcp`，界面显示 `mock：MCP 返回 pong:browser` 与 `mcp_manage` 工具卡片，且控制台零报错。

---

### User Story 2 - `template` 隔离真机测试全通 (Priority: P2)

维护者在隔离宿主 `@deepseek-ai/dsh@0.4.1-alpha.1` 上运行 `dsh-plugin-template` 的后端与浏览器真机测试，确保新插件脚手架的端到端示例可直接作为新建插件包的参考基准。

**Why this priority**: `packages/template` 是新建插件包的官方模板，浏览器真机脚本需要与 0.4.1-alpha.1 插件页交互与会话预设保持同步。

**Independent Test**: 对 `template` 依次运行 `setup-env.ts`、`run-test.ts`、`gui-up.ts` 与 `browser-test.ts`，后端 8 项与浏览器 6 项用例全部通过。

**Acceptance Scenarios**:

1. `[Real-Device: DSH]` **Given** 隔离 GUI 已启动并加载 `dsh-plugin-template`，**When** 运行浏览器用例 C1 切换到传统/标准模式并发送 `MOCK_TOOL:demo_echo {"text":"gui"}`，**Then** 页面显示 `mock：工具返回 [rdt]` 与展开后的 `demo_echo` 工具卡片。
2. `[Real-Device: DSH]` **Given** 隔离 GUI 已打开插件管理页，**When** 运行浏览器用例 C2、C4、C5 进入 `dsh-plugin-template` 详情页与「设置」标签页，进入行配置页修改前缀并保存，再输入空白前缀验证拦截，**Then** 启用开关、配置写入 `cordis.patch.yml`、热重载新前缀生效与非法草稿拦截全部断言通过，且控制台零报错。

---

### User Story 3 - `meta-tools` 隔离真机测试全覆盖并全通 (Priority: P1)

维护者在隔离宿主 `@deepseek-ai/dsh@0.4.1-alpha.1` 上运行 `dsh-plugin-meta-tools` 的后端与浏览器真机测试，真实覆盖元工具装载、工具调用、volatile 开关热重载、严格配置校验、内联指令与配置页交互。

**Why this priority**: `dsh-plugin-meta-tools` 是对外发布的核心插件包且被 `lark-bridge` 依赖，其现有 `rdt/` 目录仍为未改造的模板副本，导致启动即报未知配置键错误。

**Independent Test**: 对 `meta-tools` 依次运行 `setup-env.ts`、`run-test.ts`、`gui-up.ts` 与 `browser-test.ts`，全部后端与浏览器用例退出码为 0。

**Acceptance Scenarios**:

1. `[Real-Device: DSH]` **Given** 隔离环境按 `packages/meta-tools/rdt/env-config.ts` 初始化，**When** 运行后端用例 `run-test.ts`，**Then** 插件激活状态为 `2` 且产物与仓库 `dist` 一致，调用 `workspace_list`、`list_models`、`list_presets`、`session_list` 返回真实隔离数据，关闭并恢复工具开关通过 volatile 热更新不重启，未知配置键与半配默认模型被拒绝且恢复后重新激活，内联 `MOCK_TEXT` 与 `MOCK_TOOL` 多工具并行及原子拦截全部通过。
2. `[Real-Device: DSH]` **Given** 隔离 GUI 已启动并加载 `dsh-plugin-meta-tools`，**When** 运行浏览器用例 `browser-test.ts`，**Then** 在传统/标准模式对话中调用 `workspace_list` 并渲染工具卡片，在插件详情页确认已安装且启用，在行配置页验证默认模型选择器、默认预设选择器与三组 14 个工具开关并完成一次开关保存持久化与还原，且控制台与页面零报错。

### Edge Cases

- 会话预设触发按钮在不同宿主语言（中文/英文）下展示文案不同（如「传统模式」「标准模式」「智能体模式」「Standard」「Legacy」「Agent」），预设切换逻辑需兼容中英文与 0.4.1-alpha.1 新文案。
- `template` 的 C4 在保存新前缀后新建会话发送 `demo_echo` 时，新建会话草稿可能重新回到默认 PTC 模式，需在发送前再次确保选中传统/标准模式。
- `meta-tools` 浏览器用例在配置页切换并保存工具开关后，需在用例末尾恢复默认开启状态并写入 `cordis.patch.yml`，确保反复重跑幂等。
- 全部真机用例操作的文件与工作区严格位于隔离 `runRoot` 目录内，禁止读写主仓库或用户 `~/.dsh`。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `packages/better-mcp/rdt/run-test.ts` 的 B5 MUST 遵守 `better-mcp` 的 Turn 结束自动重置可见性契约，在 `mcp__demo__ping_mcp` 处于可见状态的新会话首轮验证 `mcp__demo__ping_mcp` 与未注册工具 `missing_tool` 混合调用时的原子拦截。
- **FR-002**: `packages/better-mcp/rdt/browser-test.ts` 的 C3 MUST 在新建会话发送 `MCP_CASE:gui_demo:browser` 前将预设切换至传统/标准模式，确保 `mcp_manage` 暴露给模型。
- **FR-003**: `packages/template/rdt/browser-test.ts` 的 C1 与 C4（含 `sendEcho`）MUST 在发送 `MOCK_TOOL:demo_echo` 前确保会话处于传统/标准模式。
- **FR-004**: `packages/template/rdt/browser-test.ts` 的 C2、C4、C5 MUST 适配 `@deepseek-ai/dsh@0.4.1-alpha.1` 插件详情页交互（点击插件卡片进入 `[data-plugin-detail]`、切换「设置」标签页、在详情页验证启用开关与打开行配置页）。
- **FR-005**: `packages/meta-tools/rdt/env-config.ts` MUST 使用 `dsh-plugin-meta-tools` 合法配置行，移除未知配置键 `prefix`。
- **FR-006**: `packages/meta-tools/rdt/run-test.ts` MUST 替换为针对 `dsh-plugin-meta-tools` 的真实后端真机用例，覆盖 A1 装载与产物校验、元工具真实调用、volatile 工具开关热更新不重启、严格配置校验与恢复、`MOCK_TEXT` 与 `MOCK_TOOL` 多工具并行及未注册工具原子拦截。
- **FR-007**: `packages/meta-tools/rdt/browser-test.ts` MUST 替换为针对 `dsh-plugin-meta-tools` 的真实浏览器真机用例，覆盖传统/标准模式工具调用卡片、插件详情页启用状态、行配置页默认模型/预设选择器与 14 个工具开关展示、配置修改持久化与还原以及控制台零报错。
- **FR-008**: 全部修改的 `rdt/` 脚本 MUST 通过根 `pnpm check:root`（含 `tsc -p tsconfig.scripts.json`、`biome check` 与根单测）以及受影响包的 `full-check`。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `better-mcp` 隔离真机后端用例 6/6 与浏览器用例 5/5 全部通过（退出码均为 0）。
- **SC-002**: `template` 隔离真机后端用例 8/8 与浏览器用例 6/6 全部通过（退出码均为 0）。
- **SC-003**: `meta-tools` 隔离真机后端用例与浏览器用例全部通过（退出码均为 0），覆盖装载、元工具调用、热更新、配置校验、内联指令与配置页交互。
- **SC-004**: 根级 `pnpm check:root` 与受影响包 `full-check` 全部通过，退出码为 0。

## Assumptions

- 本次变更仅更新 `packages/better-mcp/rdt/`、`packages/template/rdt/` 与 `packages/meta-tools/rdt/` 下的真机测试脚本，不修改插件业务源码与发布包内容。
- 三个插件包的隔离真机测试均运行在根 `pnpm-workspace.yaml` 锁定的 `@deepseek-ai/dsh@0.4.1-alpha.1` 上。
- 全部受影响包真机通过后，保留最新一轮隔离 GUI 运行并向用户提供访问 URL、状态文件路径与清理命令。
