# 工作机制

## 入口契约

宿主 loader 识别 `src/index.ts` 导出的四个符号：

| 导出 | 含义 |
| --- | --- |
| `name` | 插件标识 `dsh-plugin-git-gui`，与 `cordis.patch.yml` 的 `id` 一致 |
| `inject` | 空数组，当前不要求额外宿主服务 |
| `apply(ctx)` | 插件启用时调用，记录激活日志 |
| `Config` | 空对象 schema，满足宿主插件配置校验契约 |

## 模块划分

| 模块 | 职责 |
| --- | --- |
| `src/constants.ts` | 定义插件标识常量 `PLUGIN_NAME` |
| `src/index.ts` | 宿主入口，导出 `name`、`inject`、`Config` 与 `apply` |
| `src/client/index.ts` | 浏览器入口，在 `locale` 服务就绪时注册字典 |
| `src/client/locales.ts` | 中英文字典与 `dsh-plugin-git-gui` 命名空间声明 |

## 前端部分

`src/client/index.ts` 导出 `apply`，通过 `ctx.inject(['locale'], ...)` 等待宿主 `locale` 服务就绪后调用 `scoped.locale.register(NS, { zh, en })`，并经 `scoped.effect` 在服务撤除或插件卸载时自动释放注册。
