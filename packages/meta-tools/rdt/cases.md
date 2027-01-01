# 真机测试用例

本文件记录 `dsh-plugin-meta-tools` 的 12 项隔离真机用例与热更新步骤。

## 后端用例（`rdt/run-test.ts`）

| 编号 | 名称 | 断言 |
| --- | --- | --- |
| A1 | 隔离装载 | 隔离不变量、宿主版本对齐、插件已激活且 `workspace_list`/`list_models`/`list_presets` 已注册，`dist/index.mjs` 哈希与工作区构建一致 |
| B1 | 默认元工具并行调用 | 单回合并行调用 `workspace_list`、`list_models`、`list_presets` 与 `session_list`，结果覆盖隔离工作区、`mock-model` 与 `standard` 预设 |
| B2 | 工作区增改删闭环 | 在隔离目录依次执行 `workspace_create`、`workspace_rename` 与 `workspace_remove`，状态与返回符合契约 |
| B3 | volatile 开关热更新 | 关闭再恢复 `workspace_list` 开关时插件实例不重启，工具注册同步更新 |
| B4 | 严格配置校验 | 未知键与半配默认模型被拒绝，恢复合法配置后重新激活 |
| B5 | 内联文本控制 | `MOCK_TEXT:` 定向回复且仅作用于当前回合，普通消息恢复默认回复 |
| B6 | 内联多工具控制 | 连续 `MOCK_TOOL:` 单步多工具并行调用并汇总结果，含未注册工具时原子拦截 |

## 浏览器用例（`rdt/browser-test.ts`）

| 编号 | 名称 | 操作 | 断言 |
| --- | --- | --- | --- |
| C1 | 对话冒烟 | 在隔离工作区通过内联指令调用 `workspace_list` | 正常渲染工具卡片与回复 |
| C2 | 插件页 | 打开插件页 | 被测插件已安装且启用开关为开 |
| C3 | 行配置页渲染 | 打开行配置页 | 默认模型、默认预设选择器及 4 个分组（`sessionModel`、`workspace`、`sessionRead`、`sessionManage`）与 14 个工具开关行正常渲染 |
| C4 | 配置页开关保存 | 切换 `workspace_list` 开关并保存，随后还原 | 写入 `cordis.patch.yml` 并成功还原 |
| C5 | 控制台零报错 | 全程监听 `console.error` 与 `pageerror` | 报错条数为 0 |

## 本包热更新验证

1. 确认 GUI 正在运行，记录进程号，打开行配置页。
2. 调整 `src/client/locales.ts` 中的一处工具描述文案。
3. 运行 `pnpm --filter dsh-plugin-meta-tools build`，等待宿主替换。
4. 刷新并核对配置页展示新文案，同时 GUI 进程号不变、会话可继续。
5. 还原文案并重新构建。
