# 宿主行停用的影响

宿主可通过 profile 补丁层将可选宿主行设为 `disabled: true`。本文记录 `harness-dev-context`、`mcp-resources`、`workspace-dependencies` 三行停用后的影响与依赖方处置。

## 三行提供什么

| 行 id | 提供方包 | 提供物 | 停用后消失的内容 |
| --- | --- | --- | --- |
| `mcp-resources` | `@deepseek-ai/dsh-mcp-resources` | cordis 服务 `mcpResources`；有 provider 注册时才注册的 `list_mcp_resources`、`list_mcp_resource_templates`、`read_mcp_resource` 三个工具；`mcp-resource-servers` 提示段 | 服务、三个资源工具与资源提示段 |
| `harness-dev-context` | `@deepseek-ai/dsh-harness-dev-context` | 不注册服务；贡献提示段 `harness:source`、`app:web-surface` 与会话投影 `harnessDevLegacyPrompt` | 仅自身的提示段与投影 |
| `workspace-dependencies` | `@deepseek-ai/dsh-tool-workspace-dependencies` | 不注册服务；注册工具 `load_workspace_dependencies` | 仅该工具 |

核查依据：`dsh-mcp-resources` 以 `Service` 子类注册 `mcpResources`；另外两个包无 `Service` 子类，也无 `ctx.set` / `ctx.provide`，`inject` 分别为 `['systemPrompt', 'sessionProjections', 'webApp']` 与 `['tools']`。

## `mcpResources` 的依赖方

| 插件 | 依赖形态 | 停用后的表现 | 处置 |
| --- | --- | --- | --- |
| `dsh-plugin-better-mcp` | 无依赖。会话运行时只注入 `agents`、`sessionProjections`、`workingDirectory`、`systemPrompt`；内部名守卫只读 `mcpManager` | 不受影响，MCP 服务器管理与普通 MCP Tools 照常运行 | 保持现状 |
| `@deepseek-ai/dsh-mcp-client` | 可选：嵌套 `ctx.inject(['mcpResources'])` 只包住 provider 注册（`src/server-context.ts`） | 该服务器不注册 provider，普通 MCP 工具照常 | 保持现状 |
| `@deepseek-ai/dsh-tool-cordis` | 仅静态 API 目录提到服务名（`src/api-catalog.ts`），无注入、无调用 | 目录描述一个未挂载的服务 | 无需改动 |

设计约束：可选服务仅门禁其自身能力，不得门禁整条会话运行时。

## 另外两行的非服务影响

| 消费方 | 使用内容 | 停用后的表现 | 处置 |
| --- | --- | --- | --- |
| `@deepseek-ai/dsh-skill-office` | 提示文本提到 `load_workspace_dependencies`（`pythonEnvironment: 'workspace-dependencies'` 分支） | 模型可能调用不存在的工具；同段提示提供回退到现有环境的说明 | 该行长期停用时可改选 `pythonEnvironment: 'user'` |

`harness-dev-context` 无依赖方，停用仅移除自身贡献。

## 可选依赖的表达方式

cordis 的 `inject` 为服务名数组或名称到配置的映射，无 `{ required, optional }` 对象形式。可选依赖采用两种写法：

- 嵌套 `ctx.inject(['服务名'], callback)`：服务齐备时执行回调，服务变化时卸载并重跑；回调只装配依赖该服务的能力。
- `ctx.get('服务名')`：不声明注入，按需读取，调用方自行处理缺席。

硬依赖保留在插件顶层 `inject`。`better-mcp` 的 `tools`、`mcpManager`、`credentials` 属于硬依赖：缺少 `mcpManager` 时插件整体不启动，属于显式失败。
