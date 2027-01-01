# Research: lark-bridge 会话接管入口与视觉标识

## Repository Findings

- 现有接管与取消接管逻辑位于 `packages/lark-bridge/src/lark-super-agent/service.ts`：`manageSession` 校验会话存在、非调度会话且未被管理后，以会话标题创建任务并补发最后轮次上报；`managedTask` 按会话查找未结束任务；`endTask(taskId, 'unmanaged')` 结束任务并保留会话。
- 调度会话工具 `session_manage` 与 `session_unmanage` 位于 `packages/lark-bridge/src/sa-dispatch/tools.ts`，取消接管当前实现为查找 `managedTask` 后调用 `endTask(..., 'unmanaged')`。
- 被管理会话的共享判定为调度工作区 `message-task-status.json` 中存在未结束任务；`packages/lark-bridge/src/lark-super-agent/managed/index.ts` 在任务建立时取消等待中的提问，并通过 `TurnReporter` 补发接管前最后轮次。
- 浏览器已可读取活跃任务：`packages/lark-bridge/src/notify-tasks.ts` 的 `readActiveTasks` 返回 `available` 与 `tasks[{ id, title, sessionId }]`；`packages/lark-bridge/src/routes.ts` 提供 `GET /lark-bridge/tasks`；`packages/lark-bridge/src/client/api.ts` 与 `task-status-controller.ts` 消费该快照。
- `TaskStatusController` 当前仅在存在订阅者时拉取并按 3 秒轮询，初始快照为 `available: false`；通知卡片已通过 `useActiveTasks` 订阅实时任务状态。
- 宿主会话菜单通过 `ctx.contextMenus.register` 扩展，目标包含侧栏会话行 `session` 与对话头部更多菜单 `sessionHeader`；`resolve` 可读取可观察源并返回带 `label`、`run`、`failureLabel` 的动作；`ctx.contextMenus.notify` 提供共享 Toast 反馈。旧槽位 `sidebar.workspaces.session.menu.item` 仍存在，但宿主优先推荐菜单服务。
- 宿主输入斜杠命令由客户端 `ctx.commandUi.register` 提供本地化命令行与 `action` 行为，`available(session)` 决定命令是否出现，`run(session)` 接收含 `sessionId` 的 `ClientSessionContext`；命令行标题与描述可在每次候选计算时读取前端字典。
- `TaskLogInjector` 在调度会话每次 `agent/pre-step` 注入尚未见过的任务日志条目与归档通知，不唤醒会话；`archive-notices.json` 是跨任务结束仍保留的待注入通知示例。任务日志按活跃任务读取，任务结束时会迁入归档目录。
- `SuperAgentService.manageSession` 当前总会调用 `reportTakeover`，后者通过 `sendReport` 立即投递补发上报并可能唤醒调度会话；界面接管需要与这条立即通知链路分离，改为写入待注入的持久变化记录。
- 宿主的 `session` 与 `sessionHeader` 菜单动作通过内置菜单图标键展示图标；外部插件可省略图标或注册 `contextMenu.icon` 槽位。菜单动作按钮按目标类型是否有贡献自动显示。
- 侧栏会话行标题由宿主 `Rows.tsx` 渲染为行内第二个 `span`，所在行带有 `data-row-key="session:<sessionId>"`；宿主没有提供修改行标题样式的槽位，只有 `sidebar.session.row.leading`、`trailing`、`hover` 与菜单扩展位。会话行标题默认为主文字色，归档行降为说明色。
- 宿主主题提供蓝色链接令牌 `--dsw-alias-link` 与业务主色令牌 `--dsw-alias-state-business-primary`，侧栏活动文件夹已使用业务主色；宿主标题强调字重使用 500 风格，加粗标识可使用 600。
- 系统 `lark-super-agent` 行与主行可独立启停；接管与取消接管依赖 `ctx.get('larkSuperAgent')` 服务，缺失时不能执行但不应影响主行其他功能。
- 本次功能的归属行为 `lark-super-agent` 行：该行当前未声明 `webServer` 依赖，新服务端入口应在该行内按可选服务注册；浏览器产物按包只挂在根行上，菜单、命令与样式需通过 `lark-super-agent` 行可用状态门控，行停用时不得保留入口或样式。
- `packages/lark-bridge/src/index.ts` 当前注册路由只提供状态、检测与任务快照；新增写操作需沿用回环与同源校验，不向前端泄露内部错误细节。
- 宪法约束：用户可见文案必须同时提供 `zh` 与 `en` 且键集一致，禁止硬编码界面字符串；前端样式优先复用宿主主题令牌；涉及真实交互的变更必须执行四重隔离真机测试；用户可见行为变化需更新 `README.md` 与包内相关文档，并添加 changeset。
