# Research: 更新真机测试用例适配 DSH 0.4.1-alpha.1

## Repository Findings

- **受影响包**：
  - `packages/better-mcp`（`dsh-plugin-better-mcp`）
  - `packages/template`（`dsh-plugin-template`）
  - `packages/meta-tools`（`dsh-plugin-meta-tools`）
- **脚本质量门禁**：根 `tsconfig.scripts.json` 将 `packages/*/rdt` 纳入 TypeScript 严格检查（`nodenext`、`erasableSyntaxOnly: true`），根 `pnpm check:root` 同步执行类型检查与 `biome check`。
- **`better-mcp` 后端 B5 失败根因**：
  - `packages/better-mcp/src/visibility.ts` 与 `packages/better-mcp/docs/how-it-works.md` 规定：会话首个 Turn 未显式选择时按 `!lazy` 计算可见性；任意 Turn 结束后（`turn/end` 早于最新目录消息）全部服务器按 `inactive` 重置。
  - `packages/better-mcp/rdt/run-test.ts` 的 B5 在同一会话 `rdt-mock-tool` 中连续执行两轮：Turn 1 调用 `lazy: false` 的 `mcp__demo__ping_mcp` 后触发 `turn/end` 并自动重置该服务器为 `inactive`，Turn 2 再同时发送 `MOCK_TOOL:mcp__demo__ping_mcp` 与 `MOCK_TOOL:missing_tool` 时，两个工具均不可用，实际返回 `mock：工具不可用 (mcp__demo__ping_mcp, missing_tool)`，与断言 `mock：工具不可用 (missing_tool)` 冲突。
- **Web GUI 默认 PTC 模式影响 `better-mcp` C3 与 `template` C1**：
  - `@deepseek-ai/dsh@0.4.1-alpha.1` 的 Web GUI 新建会话默认使用智能体模式（PTC 模式），模型请求仅暴露 `run_code` 工具。
  - `packages/better-mcp/rdt/browser-test.ts` 的 C3 与 `packages/template/rdt/browser-test.ts` 的 C1 未切换会话预设至传统/标准模式，导致 `mcp_manage` 与 `demo_echo` 均不在模型请求工具集中。
  - `packages/practical-tool-bundle/rdt/browser-test.ts` 的 `selectPreset` 已验证 0.4.1-alpha.1 预设切换方式（匹配 `/传统模式|标准模式|Legacy|Standard/`）。
- **`template` 浏览器 C2、C4、C5 失败根因**：
  - `packages/template/rdt/browser-test.ts` 沿用旧版插件页交互（在列表卡片 `[data-plugin-package]` 上查找 `switch` 与「查看 <名称>」按钮）。
  - 在 `0.4.1-alpha.1` 宿主中，插件启用开关与配置入口位于点击卡片后进入的详情视图 `[data-plugin-detail="<plugin>"]` 及「设置」标签页内，参考 `packages/lark-bridge/rdt/browser-test.ts` 的 `openPackageDetail` 与 `openRowConfig`。
- **`meta-tools` 真机用例未适配根因**：
  - `packages/meta-tools/rdt/env-config.ts` 向 `dsh-plugin-meta-tools` 写入未知配置键 `prefix: rdt`，被 `packages/meta-tools/src/config.ts` 的 `resolveConfig` 拒绝并抛出 `unknown config key "prefix"`，导致 A1 激活失败。
  - `packages/meta-tools/rdt/run-test.ts` 与 `packages/meta-tools/rdt/browser-test.ts` 仍保留 `template` 的 `demo_echo`、`prefix` 与 `[data-dsh-template-demo]` 断言。
  - `packages/meta-tools/src/constants.ts` 与 `packages/meta-tools/src/client/config-page.tsx` 声明了 14 个工具开关（分组 `workspace`、`sessionRead`、`sessionManage`）、默认模型选择器（`[data-dsh-meta-tools-model="default"]`）与默认预设选择器（`[data-dsh-meta-tools-preset="default"]`），通过 `plugins.row.config` 槽位挂载配置页。
- **宪章与测试约束**：
  - 遵循 `.specify/constitution.md` 原则 II（自封闭与四重隔离）、原则 IV（`pnpm check:root` 与受影响包 `full-check`）、原则 V（仅使用仓库内相对路径或公开 URL）、原则 VII（TS 脚本规范与输出克制）。

## Technical Decisions

### Decision 1: `better-mcp` 后端 B5 隔离 Turn 边界验证原子拦截

- **Decision**: 在 `packages/better-mcp/rdt/run-test.ts` 的 B5 中，使用独立新会话 `rdt-mock-tool-blocked`（会话首轮，`lazy: false` 默认 active）验证 `MOCK_TOOL:mcp__demo__ping_mcp` 与 `MOCK_TOOL:missing_tool` 混合调用时的原子拦截。
- **Rationale**: `better-mcp` 按设计在任意 Turn 结束后重置全部服务器为 `inactive`。在首轮开启的新会话上执行混合拦截，`mcp__demo__ping_mcp` 处于可见状态，`missing_tool` 未注册，能够准确验证仅报 `missing_tool` 不可用且零工具执行。
- **Alternatives considered**: 改为仅使用 `mcp_manage` 与 `missing_tool` 组合会跳过真实 MCP 服务器的工具可用性路径，验证力度弱于新会话首轮方案。

### Decision 2: 隔离环境配置 `agent-preset-registry` 启用 `standard` 默认预设

- **Decision**: 参考 `packages/practical-tool-bundle/rdt/env-config.ts`，在 `packages/better-mcp/rdt/env-config.ts`、`packages/template/rdt/env-config.ts` 与 `packages/meta-tools/rdt/env-config.ts` 的 `cordisPatchLines` 中统一声明 `agent-preset-registry` 配置 `default: standard` 与 `legacyEnabled: true`。
- **Rationale**: `@deepseek-ai/dsh@0.4.1-alpha.1` 的 Web profile 默认将 `agent-preset-registry.default` 设为 `ptc`（仅暴露 `run_code`），并将 `standard` 预设标记为 `availability: legacy`（默认不在预设选择器中出现）。通过隔离补丁启用 `standard` 为默认预设，可使 Web GUI 会话直接向模型暴露被测插件工具并保持与仓库既有真机环境一致。
- **Alternatives considered**: 仅在前端点击预设切换按钮无法在 `legacyEnabled` 为关闭时找到 `standard` 选项。

### Decision 3: `template` 与 `meta-tools` 浏览器用例统一适配 0.4.1-alpha.1 插件详情页

- **Decision**: 复用 `packages/lark-bridge/rdt/browser-test.ts` 已验证的 0.4.1-alpha.1 交互方式：进入插件页后点击 `[data-plugin-package="<plugin>"]` 卡片进入 `[data-plugin-detail="<plugin>"]`，在详情页内检查启用开关（`getByRole('switch')`），切换到「设置」/「Settings」标签页后再点击配置按钮打开 `[data-plugin-config]`。
- **Rationale**: 0.4.1-alpha.1 宿主将插件启用开关与行配置入口迁移至插件详情页，与 `lark-bridge` 和 `skill-folder` 已通过的浏览器用例保持一致。
- **Alternatives considered**: 仅保留旧列表页选择器在 0.4.1-alpha.1 上必然超时失败。

### Decision 4: `meta-tools` 真机用例全面按插件真实能力设计

- **Decision**:
  - `packages/meta-tools/rdt/env-config.ts` 仅写入 `- id: "dsh-plugin-meta-tools"`（合法默认全开配置）。
  - `packages/meta-tools/rdt/run-test.ts` 保留 A1 装载与产物校验，重构 B1–B6 覆盖元工具调用（`workspace_list`、`list_models`、`list_presets`、`session_list`）、工作区增改删闭环（在隔离 `runRoot` 下创建临时目录）、volatile 工具开关热重载（关闭与恢复 `workspace_list` 且 uid 不变）、严格配置校验（拒绝未知键与半配默认模型并恢复激活）、`MOCK_TEXT` 与 `MOCK_TOOL` 多工具并行及原子拦截。
  - `packages/meta-tools/rdt/browser-test.ts` 实现 C1–C5：传统/标准模式调用 `workspace_list` 与工具卡片、插件详情页启用校验、行配置页渲染（默认模型选择器、默认预设选择器与三组 14 个工具开关）、切换 `workspace_list` 开关保存写入 `cordis.patch.yml` 并还原、控制台与页面零报错。
- **Rationale**: 直接覆盖 `dsh-plugin-meta-tools` 的全部宿主服务集成点与前端配置表单契约，并确保所有操作严格封闭在隔离目录中。
- **Alternatives considered**: 仅删掉 `prefix` 而不重写 `run-test.ts` 与 `browser-test.ts` 仍会因 `demo_echo` 与 `[data-dsh-template-demo]` 缺失而失败。
