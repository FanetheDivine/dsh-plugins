# 工作机制

## 入口契约

宿主 loader 识别 `src/index.ts` 导出的四个符号：

| 导出 | 含义 |
| --- | --- |
| `name` | 插件标识 `dsh-plugin-template`，与 `cordis.patch.yml` 的 `id` 一致 |
| `inject` | `['tools', 'llm', 'tokenMeter', 'sessions']` |
| `apply(ctx, config)` | 插件启用时调用，`config` 来自插件行的 `config` 字段 |
| `Config` | 配置 schema，宿主据此校验配置并提供热重载与面板表单 |

- `inject` 列出 `apply` 必需的宿主服务。
- 需要热重载的 `Config` 字段用 `.volatile()` 标记。
- 宿主类型经 `src/types.ts` 以 type-only 方式导入。

## 模块划分

| 模块 | 职责 |
| --- | --- |
| `src/index.ts` | 宿主入口，导出 `name`、`inject`、`apply`、`Config` |
| `src/config.ts` | `Config` schema、默认值、严格校验与热重载读取 |
| `src/constants.ts` | 共享常量 |
| `src/demo-tool.ts` | `demo_echo` 工具定义与参数校验 |
| `src/events.ts` | agent 事件监听示例 |
| `src/types.ts` | 宿主类型再导出 |
| `src/utils.ts` | 零依赖工具函数 |
| `src/client/index.ts` | 浏览器入口：按服务分组注册字典、示例行与配置页 |
| `src/client/config-form.ts` | 配置页草稿模型与行键常量 |
| `src/client/config-page.tsx` | 配置页的 `summary` 与 `page` 视图 |
| `src/client/demo-dock.tsx` | 前端示例行组件 |
| `src/client/locales.ts` | 中英文字典与命名空间 |

## 运行流程

`apply` 依次完成四件事：

1. `readConfig` 展开 `.volatile()` 引用并经 `resolveConfig` 做严格校验（缺省或 `null` 回落默认值，未知键或非法值抛错，返回冻结对象）。
2. `demoEnabled` 为 `true` 时通过 `ctx.tools.register` 注册 `demo_echo` 工具。
3. 监听 `loader/volatile-update`，配置变化后按新值注册或注销工具；读取失败时记录警告并保持当前状态。
4. `setupDemoListeners` 注册 agent 事件监听，日志每次经 `getPrefix()` 读取实时前缀。

### 配置字段

`Config` 声明两个 `.volatile()` 字段：

| 字段 | 默认值 | 作用 |
| --- | --- | --- |
| `demoEnabled` | `true` | 是否注册 `demo_echo` |
| `prefix` | `demo` | 工具说明与事件日志的前缀，至少包含一个非空白字符 |

### 工具注册与参数声明

`demo_echo` 收到调用时用 zod 校验参数，非法输入返回提示文本，合法输入返回 `[prefix] (session <id>) <text>`。

宿主枚举工具声明时会把 `parameters` 作为无损 JSON 克隆（纯对象、数组、字符串、有限数字、布尔与 `null`；对象原型为 `null` 或 `Object.prototype`；自有键均为可枚举字符串键；无循环引用）。因此 `demo_echo` 将类型校验与模型声明分离：

| 职责 | 位置 |
| --- | --- |
| 参数类型与运行时校验 | `ECHO_ARGS_SCHEMA` 与 `parseEchoArgs` |
| 模型可见的无损 JSON 声明 | `ECHO_PARAMETERS`（受 `ParametersSchemaOf<EchoArgs>`、`AssertRequiredKeysInSync` 与 `AssertPropertyKeysInSync` 类型约束） |

- `tests/tool-schema.test.ts` 验证 `ECHO_PARAMETERS` 通过 `tests/support/lossless-json.ts` 校验，并与 `z.toJSONSchema(ECHO_ARGS_SCHEMA)` 剔除 `$schema` 与 `~standard` 后结构一致。
- `z.toJSONSchema` 返回值带有不可枚举的 `~standard` 键；宿主支持后按 [known-risks.md](./known-risks.md#工具声明-ztojsonschema-核对) 简化。

### 事件监听

`ctx.on(event, listener)` 注册的监听随插件卸载自动释放：

| 类别 | 行为 | 示例 |
| --- | --- | --- |
| emit | 同步通知 | `agent/created`、`agent/status` |
| waterfall | 中间件，调用 `next()` 继续链路 | `agent/pre-step` |
| serial | 按注册顺序依次 await | `agent/turn-stopping` |

## 前端部分

`src/client/index.ts` 只导出 `apply`，不声明顶层必需服务，而是按功能分别调用 `ctx.inject`：

| 功能 | 等待的服务 | 注册内容 |
| --- | --- | --- |
| 字典 | `locale` | `ctx.locale.register` 注册 `dsh-plugin-template` 命名空间的中英文字典 |
| 示例行 | `slots`、`locale` | `ctx.slots.inject` 等待 `conversation.composer.dock` 槽位就绪后注册示例行（`id`、`order`、`locale`） |
| 配置页 | `slots`、`locale`、`configForms` | `ctx.configForms.get` 获取该行表单，向 `plugins.row.config` 注册配置页 |

- 服务缺失时对应功能跳过，其余功能照常；服务晚就绪或重载时随 `ctx.effect` 与 `ctx.slots.inject` 自动装卸与清理。
- 配置页在 `plugins.row.config` 槽位（键为 `dsh-plugin-template#dsh-plugin-template`）按 `view` 区分 `page`（表单与保存按钮）与 `summary`（摘要文案），由 `SettingsFormModel` 暂存草稿并在空白前缀时禁用保存按钮并标红提示。
- 示例行与配置页使用 `--dsw-*` 主题令牌与行内样式，跟随宿主明暗主题。
