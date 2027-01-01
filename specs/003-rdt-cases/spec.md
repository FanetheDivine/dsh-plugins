# Feature Specification: 更新真机测试用例适配 DSH 0.4.1-alpha.1

**Feature Branch**: `fix/003-rdt-cases`

**Created**: 2027-01-01

**Status**: Draft

**Input**: User description: "更新用例"

**Affected Packages**:
- 仓库共享真机测试通用库（`.agents/skills/real-device-test/scripts/` 与 `tests/rdt-*.test.ts`）
- `packages/better-mcp`（`dsh-plugin-better-mcp`）
- `packages/template`（`dsh-plugin-template`）
- `packages/meta-tools`（`dsh-plugin-meta-tools`）
- `packages/practical-tool-bundle`（`dsh-plugin-practical-tool-bundle`）
- `packages/skill-folder`（`dsh-plugin-skill-folder`）
- `packages/lark-bridge`（`dsh-plugin-lark-bridge`）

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

---

### User Story 4 - 真机测试通用库覆盖多预设会话与多 step/多工具编排 (Priority: P1)

维护者在编写任意插件的后端或浏览器真机测试时，可直接调用通用库完成：创建指定预设会话、调用任意工具、在单 step 内并行调用多个工具、连续控制单 turn 内多个 step（含每步按最新工具列表做可用性校验、定向文本终止或错误注入），以及复用通用隔离预设配置与浏览器页面操作辅助，减少各包自定义 `mock-provider` 与脚本样板。

**Why this priority**: `better-mcp`（单 turn 内先 `mcp_manage active` 再调用新出现工具）、`practical-tool-bundle`（单 step 并行多工具与多 step 编排）以及 `skill-folder`/`meta-tools`/`template`（指定预设会话）均依赖同一组底层原语，收口到通用库可显著降低宿主升级时的维护成本。

**Independent Test**: 根级单测 `pnpm test:root` 验证多 step/并行多工具/Turn 边界/错误分支纯逻辑全通；`better-mcp` 移除自定义 `mock-provider.ts` 并使用通用多 step 能力通过全量后端与浏览器真机；`meta-tools`、`template`、`skill-folder` 复用通用库通过全量真机；`practical-tool-bundle` 使用通用库并行/多步能力回归通过。

**Acceptance Scenarios**:

1. `[Unit: Function I/O]` **Given** 使用 `MOCK_STEP` 分隔的连续多 step 内联指令（含单 step 多工具并行、某步 `MOCK_TEXT` 终止、某步 `MOCK_ERROR` 注入与空 step / 语法非法边界），**When** 调用 `parseMockDirective`、`formatMockTurn`、`planMockResponse` 与 `hasInlineDirectiveTurn`，**Then** 每步按当前 turn 内已发生的 `assistant` 数量准确推进，单步工具基于当步最新 `tools` 列表做原子校验，步数耗尽后汇总最近一步工具结果，且完全兼容既有单 step `MOCK_TEXT` 与 `MOCK_TOOL` 行为。
2. `[Real-Device: DSH]` **Given** 隔离环境通过 `RdtEnvCustomization.defaultPreset` 声明默认预设并调用通用 `session-ops.ts` 的 `createSession({ preset })`，**When** 创建 `standard` 或 `ptc` 等指定预设会话并调用 `runToolTurn` / `runStepsTurn`，**Then** 会话准确挂载目标预设并可完成任意单工具、单 step 多工具并行与单 turn 连续多 step 工具编排。
3. `[Real-Device: DSH]` **Given** `better-mcp` 移除包内 `mock-provider.ts` 改用通用 `mock-provider.ts` 与 `MOCK_STEP` 多 step 编排，`meta-tools` 与 `template` 改用通用 `session-ops.ts` 与 `browser-ops.ts`，`skill-folder` 与 `practical-tool-bundle` 接入通用预设/会话辅助，**When** 运行隔离真机测试，**Then** 全部后端与浏览器用例退出码为 0。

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
- **FR-008**: 全部修改的 `rdt/` 脚本与通用脚本 MUST 通过根 `pnpm check:root`（含 `tsc -p tsconfig.scripts.json`、`biome check` 与根单测）以及受影响包的 `full-check`。
- **FR-009**: `.agents/skills/real-device-test/scripts/mock-directive.ts` 与 `mock-provider.ts` MUST 支持在单个 turn 内通过 `MOCK_STEP` 分隔行连续编排多个 step；每个 step 支持单工具调用、多工具并行调用（连续多行 `MOCK_TOOL:`）、定向文本结束（`MOCK_TEXT:`）或强制错误结束（`MOCK_ERROR:`）；推进时按当前 turn 内 `assistant` 消息数索引步骤，每步基于当步最新 `tools` 做原子校验。
- **FR-010**: `.agents/skills/real-device-test/scripts/mock-directive.ts` MUST 导出强类型指令构造辅助函数（`formatMockText`、`formatMockToolCall`、`formatMockStep`、`formatMockTurn`），并与现有单步 `MOCK_TEXT:` / `MOCK_TOOL:` 语法完全兼容。
- **FR-011**: `.agents/skills/real-device-test/scripts/session-ops.ts` MUST 真实支持在 `dsh 0.4.1-alpha.1` 上通过 `agentPresets.resolve` + `installModelSelection` + `agentPresets.mount` 创建指定预设的会话，并提供 `runToolTurn`、`runStepsTurn`、`parseRdtCliArgs` 与 `createRdtTestRunner` 等通用能力。
- **FR-012**: `.agents/skills/real-device-test/scripts/setup-env.ts` 与 `plugin-ops.ts` MUST 在 `RdtEnvCustomization` 中支持 `defaultPreset` 与 `legacyPresetsEnabled`，统一生成 `agent-preset-registry` 隔离补丁。
- **FR-013**: `.agents/skills/real-device-test/scripts/browser-ops.ts` MUST 封装通用浏览器真机能力（CLI 解析、Playwright 启停与错误收集、欢迎弹窗关闭、工作区选择、预设切换、插件详情页与行配置页打开、工具卡片展开、结果落盘）。
- **FR-014**: `packages/better-mcp/rdt/` MUST 迁移至通用 `mock-provider.ts`（删除冗余 `packages/better-mcp/rdt/mock-provider.ts`）与通用 `session-ops.ts` / `browser-ops.ts` / `defaultPreset`，使用通用多 step 编排驱动 B2 与 C3；`packages/meta-tools/rdt/`、`packages/template/rdt/`、`packages/skill-folder/rdt/` 与 `packages/practical-tool-bundle/rdt/` MUST 同步复用新通用能力并保持全部用例通过。
- **FR-015**: `tests/rdt-mock-directive.test.ts` 与相关根单测 MUST 完整覆盖多 step 编排、单 step 多工具并行、Turn 边界切分、动态工具变化校验、错误注入及非法输入边界；`.agents/skills/real-device-test/SKILL.md` MUST 同步更新通用库与 `MOCK_STEP` 使用说明。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `better-mcp` 隔离真机后端用例 6/6 与浏览器用例 5/5 全部通过（退出码均为 0）。
- **SC-002**: `template` 隔离真机后端用例 8/8 与浏览器用例 6/6 全部通过（退出码均为 0）。
- **SC-003**: `meta-tools` 隔离真机后端用例与浏览器用例全部通过（退出码均为 0），覆盖装载、元工具调用、热更新、配置校验、内联指令与配置页交互。
- **SC-004**: 根级 `pnpm check:root` 与受影响包 `full-check` 全部通过，退出码为 0。
- **SC-005**: 根级单测完整覆盖通用多 step / 多工具并行 / 预设配置纯逻辑，全部通过。
- **SC-006**: `better-mcp`（无自定义 `mock-provider.ts`）、`meta-tools`、`template`、`skill-folder` 与 `practical-tool-bundle` 隔离真机测试全通，验证多预设会话创建、单 step 多工具并行与单 turn 连续多 step 能力在真实宿主上端到端生效。

## Assumptions

- 本次变更仅涉及 `.agents/skills/real-device-test/` 通用库、根级 `tests/rdt-*.test.ts` 单测与各包 `packages/<pkg>/rdt/` 真机脚本，不修改插件业务源码与发布包内容。
- `lark-bridge` 与 `practical-tool-bundle` 中依赖宿主异步阻塞门（`HOLD_CASE`、`tool-step.ready`/`tool-step.go`）或复杂动态脚本的自定义 `mock-provider.ts` 可继续作为扩展点保留，并按需复用通用 `mock-directive.ts` 与 `defaultPreset`。
- 三个插件包及本次改造包的隔离真机测试均运行在根 `pnpm-workspace.yaml` 锁定的 `@deepseek-ai/dsh@0.4.1-alpha.1` 上。
- 全部受影响包真机通过后，保留隔离 GUI 运行并向用户提供访问 URL、状态文件路径与清理命令。
