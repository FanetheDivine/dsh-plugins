# 真机测试用例

本文件记录 `dsh-plugin-better-mcp` 的本地测试 MCP 服务器、11 项隔离真机用例与热更新步骤。

## 专属夹具与多步指令

- `rdt/test-mcp-server.ts`：本地 stdio MCP 测试服务器，提供 `ping_mcp` 工具供真机挂载与按需激活测试。
- 多步链路经 `MOCK_STEP` 指令编排：懒加载服务器不可见时先调用 `mcp_manage` 激活，下一步调用 `mcp__<server>__ping_mcp` 并汇总工具结果。

## 后端用例（`rdt/run-test.ts`）

| 编号 | 名称 | 断言 |
| --- | --- | --- |
| A1 | 隔离装载 | 隔离不变量与宿主版本对齐，插件已激活，`mcp_manage` 已注册，版本和 `dist/index.mjs` 哈希与工作区构建一致 |
| B1 | 热更新挂载 | volatile 更新 `servers` 后自动挂载本地 stdio MCP 服务器且不重挂插件 |
| B2 | 懒加载可见性 | `lazy: true` 服务器首轮隐藏，`mcp_manage` active 后可见并执行，Turn 结束后恢复隐藏 |
| B3 | 配置恢复 | 未知配置键使插件拒绝或加载失败，恢复 `{ servers: {} }` 后重新激活 |
| B4 | 内联文本控制 | `MOCK_TEXT:` 定向返回多行文本，空内容返回错误提示，下一轮普通消息恢复 `mock：已收到` |
| B5 | 内联多工具控制 | 多条连续 `MOCK_TOOL:` 同回合并行调用并汇总工具结果，含未注册工具时原子拒绝 |

## 浏览器用例（`rdt/browser-test.ts`）

| 编号 | 名称 | 操作 | 断言 |
| --- | --- | --- | --- |
| C1 | 侧栏入口提示与直达配置页 | 悬停、键盘聚焦并点击侧栏 MCP 入口按钮，再收起与展开侧栏 | 按钮无原生 `title`，悬停与聚焦时提示在 150ms 内出现且与 `aria-label` 一致，悬停仅显示一个提示气泡，展开侧栏位于上方、窄栏位于右侧；点击直接打开组合包详情页并渲染 `plugins.bundle.config` 面板，启用开关为开 |
| C2 | 新增服务器 | 在组合包面板新增并保存 `gui_demo` | `cordis.patch.yml` 写入配置，面板列出 `gui_demo` |
| C3 | 对话链路 | 在隔离工作区新建会话执行懒加载服务器激活与 `ping_mcp` 调用 | 经 `mcp_manage` 激活并调用 MCP 返回 `pong:browser`，工具卡片可见 |
| C4 | 删除服务器 | 在面板删除 `gui_demo` 并确认 | `cordis.patch.yml` 清理对应配置 |
| C5 | 控制台零报错 | 全程监听 `console.error` 与 `pageerror` | 报错条数为 0 |

## 本包热更新验证

1. 确认 GUI 正在运行，记录进程号，在面板新增本地测试 MCP 服务器。
2. 调整 `src/tools.ts` 中 `mcp_manage` 的返回摘要文案。
3. 运行 `pnpm --filter dsh-plugin-better-mcp build`，等待宿主替换。
4. 发送 `MOCK_TOOL:mcp_manage {"command":"active","server":"<name>"}`，确认返回新文案且 GUI 进程号不变、会话可继续。
5. 还原修改并重新构建。
