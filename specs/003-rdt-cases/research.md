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
