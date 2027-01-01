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

## Technical Decisions

### Decision 1: 功能归属与启用门控

- **Decision**: 服务端状态与操作路由注册在 `lark-super-agent` 行，使用可选注入的 `webServer` 与 `connection`；浏览器入口仍随根行的客户端包加载，但所有菜单、命令与标题样式都通过轮询 `/lark-super-agent/session/status` 判断该行是否可用，行停用时自动隐藏入口并清空样式。
- **Rationale**: DSH 客户端产物只挂在包根行上，子行不能独立提供客户端模块；由 `lark-super-agent` 行拥有路由与操作，并以路由可用性门控界面，满足功能归属该行且停用后不残留入口。
- **Alternatives considered**: 把客户端功能挂到主行并始终生效，会让停用 `lark-super-agent` 后仍保留入口；新增宿主 loader 状态路由放入主行会把功能状态带回主行。

### Decision 2: 界面操作使用静默变化日志

- **Decision**: 在调度工作区新增 `session-changes.json` 保存界面的接管与取消接管事件，记录标识、动作、会话、任务、标题与时间。界面动作不调用接管补发上报也不使用 `agent.steer`；`TaskLogInjector` 在调度会话下一次 `agent/pre-step` 注入尚未见过的 `<session_change>` 块，并在注入后清理记录。
- **Rationale**: 任务日志在任务结束时迁入归档，无法承载取消接管的通知；复用归档通知的“持久化、下一次注入、按事件日志去重清理”模式可覆盖接管与取消接管，且不唤醒调度会话。
- **Alternatives considered**: 写入任务日志会在取消接管时随任务归档而丢失；复用立即上报链路会唤醒调度会话并打断用户操作的静默性。

### Decision 3: 服务层共享操作入口

- **Decision**: `SuperAgentService` 新增界面操作入口 `applySessionAction(sessionId, action)`，`action` 取 `takeover`、`release` 或 `toggle`；`manageSession` 保留给 `session_manage` 工具并继续补发上报。界面 `takeover` 复用任务创建与提问清理逻辑但不补发上报，`release` 以 `unmanaged` 结束任务并写变化记录。
- **Rationale**: 菜单需要显式动作以避免陈旧状态触发反向切换，`/manage` 需要服务端按当前台账原子决定方向；共享内部校验可保持错误语义与既有工具一致。
- **Alternatives considered**: 在前端判断切换方向会产生并发竞态；复制一套任务创建逻辑会造成行为漂移。

### Decision 4: 浏览器入口与状态同步

- **Decision**: 新增 `SessionControlController`，启动后每 3 秒请求 `/lark-super-agent/session/status`，返回 `active`、`available`、`tasks` 与 `dispatchSessionId`。菜单通过 `ctx.contextMenus.register` 注册到 `session` 与 `sessionHeader` 目标，按状态切换为「接管会话」或「取消接管」；斜杠命令通过 `ctx.commandUi.register` 注册单个 `manage` 动作命令，名称为「接管」，描述为「由调度会话接管此会话，或取消接管」，执行时调用服务端 `toggle`。操作成功后立即刷新控制器并弹出本地化 Toast。
- **Rationale**: 复用宿主原生命令与菜单服务，保持本地化文案与键盘可访问性；控制器同时驱动菜单状态、命令可用性与标题样式，状态来源统一。
- **Alternatives considered**: 注册宿主命令只能使用静态英文描述，不符合前端字典约束；旧菜单槽位不能使用菜单数据动作与共享 Toast。

### Decision 5: 侧栏标题样式注入

- **Decision**: 客户端在 `ctx.effect` 中维护一个 `<style>` 元素，为 `tasks` 中的会话生成规则，命中 `[data-row-key="session:<id>"] > span:nth-of-type(2)`，设置 `color: var(--dsw-alias-link)` 与 `font-weight: 600`；控制器停用或任务清空时清空规则。
- **Rationale**: 宿主未提供修改会话行标题样式的槽位，`data-row-key` 与行内标题元素是当前宿主稳定结构；主题令牌与宿主蓝色链接一致。
- **Alternatives considered**: 在尾部槽位渲染标记并用父选择器同样依赖宿主结构；替换整行组件没有可用槽位。

### Decision 6: 浏览器接口与错误契约

- **Decision**: 新增 `/lark-super-agent/session/status` 与 `/lark-super-agent/session/manage` 两条同源路由，沿用回环、`Origin` 与 `connection.requestRejection` 校验；请求体限制 16 KiB 并校验字段；服务层使用 `BridgeError` 稳定错误码，前端按错误码映射本地化提示。
- **Rationale**: 与现有路由安全边界一致，稳定错误码避免向前端泄露内部堆栈或会话异常文本。
- **Alternatives considered**: 复用主行 `/lark-bridge/*` 路由会让接口归属主行，且 `/manage` 需要新的写操作语义。

### Decision 7: 依赖与测试边界

- **Decision**: 客户端使用结构化最小接口接入 `contextMenus` 与 `commandUi`，不新增 npm 依赖；纯逻辑与控制器通过依赖注入在 Node 单测覆盖，样式命中、菜单、命令与行停用通过隔离真机浏览器用例验证。
- **Rationale**: 避免引入新的宿主客户端包版本与锁文件变更；`dsh-client-ui-context-menu` 与 `dsh-client-ui-commands` 在标准组合中提供对应服务。
- **Alternatives considered**: 新增三个宿主客户端包依赖需要扩充 catalog 与最小发布年龄清单，收益仅为类型声明。

