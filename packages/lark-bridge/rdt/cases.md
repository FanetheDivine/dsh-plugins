# 真机测试用例

本文件记录 `dsh-plugin-lark-bridge` 的专属模拟指令、13 项隔离真机用例与热更新步骤。

## 专属模拟指令与环境配置

- `rdt/env-config.ts` 在隔离 profile 中保留三行补丁（主行、`lark-super-agent`、`preset-sa-dispatch`），叠加隔离 `workspaceRoot` 与 `rdt/mock-provider.ts`。
- `rdt/mock-provider.ts` 除共享内联指令外，提供 `HOLD_CASE`（阻塞/并发分叉验证）、`finish-error`（失败轮次模拟）与 `RDT_GUI_PING`（GUI 冒烟对话）。

## 后端用例（`rdt/run-test.ts`）

| 编号 | 名称 | 断言 |
| --- | --- | --- |
| A1 | 隔离装载 | 隔离不变量与宿主版本对齐，主行、`lark-super-agent` 与 `preset-sa-dispatch` 均已激活，版本和三个宿主产物哈希与工作区构建一致 |
| B1 | 工具可见性 | `lark_notify` 仅对 `state.json` 记录的桥接会话可见，非桥接会话不可见 |
| B2 | 热更新与恢复 | 修改 `volatile` 配置不重启实例，未知配置键加载失败并在恢复后重新激活 |
| B3 | 调度预设 | `SA-调度会话` 预设包含调度工具与 `session_create`、`session_fork`，不含 `ask_user` |
| B4 | 同源路由 | `/lark-bridge/status` 与 `/lark-bridge/tasks` 返回 200 JSON 且不泄漏 `ownerOpenId` |
| B5 | 会话分叉 | `session_fork` 从最末端分叉已完成与运行中会话且不加入任务，空白源会话报错 |
| B6 | 内联文本控制 | `MOCK_TEXT:` 定向返回多行文本，空内容返回错误提示，下一轮普通消息恢复 `mock：已收到` |
| B7 | 内联多工具控制 | 多条连续 `MOCK_TOOL:` 同回合并行调用并汇总工具结果，含未注册工具时原子拒绝 |

## 浏览器用例（`rdt/browser-test.ts`）

| 编号 | 名称 | 操作 | 断言 |
| --- | --- | --- | --- |
| C1 | 对话冒烟 | 关闭初始弹窗，在隔离工作区发送 `RDT_GUI_PING` | 收到 `mock：已收到` 回复 |
| C2 | 插件页 | 打开插件页 | 已安装插件列出 `dsh-plugin-lark-bridge`，启用开关为开 |
| C3 | 主行配置页 | 插件页 → 包详情 → 主行「配置」 | 连接面板、工作区、模型与预设选择器可见 |
| C4 | 调度行配置页 | 插件页 → 包详情 → 调度行「配置」，切换默认任务类型并保存 | `cordis.patch.yml` 写入 `defaultTaskType: complex` |
| C5 | 控制台零报错 | 全程监听 `console.error` 与 `pageerror` | 报错条数为 0 |
| C6 | 会话菜单接管 | 在普通会话侧栏行菜单与对话头部更多菜单分别选择「接管此会话」，再选择「取消接管」 | 菜单文案随状态在「接管此会话」与「取消接管」间切换，操作后显示本地化成功反馈，任务台账产生后以 `unmanaged` 结束，会话保留 |
| C7 | `/manage` 命令 | 在输入框输入 `/` 打开命令菜单并执行 `/manage`，再次执行 | 只显示一个「接管或取消接管」命令，未接管时建立任务并显示已接管反馈，再次执行结束任务并显示已取消接管反馈 |
| C8 | 接管标题样式与行停用 | 接管会话后查看侧栏标题，修改标题并取消接管，再停用 `lark-super-agent` 行 | 被接管标题使用宿主链接蓝色并加粗，重命名后保持，取消接管后恢复默认，停用行后菜单动作、`/manage` 命令与标题样式全部消失 |

## 本包热更新验证

1. 确认 GUI 正在运行，记录进程号，打开主行配置页。
2. 调整 `src/client/locales.ts` 中的一处配置页文案。
3. 运行 `pnpm --filter dsh-plugin-lark-bridge build`，等待宿主替换。
4. 刷新并核对配置页展示新文案，同时 GUI 进程号不变、会话可继续。
5. 还原文案并重新构建。
