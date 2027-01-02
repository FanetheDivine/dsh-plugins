# 真机测试用例

本文件记录 `dsh-plugin-practical-tool-bundle` 独有的隔离真机用例、专属环境变量、触发标记与热更新步骤。

## 专属环境变量与触发标记

- `DSH_PRACTICAL_TOOLS_PROBE=1`（由 `rdt/env-config.ts` 默认注入）：开放 `/api/dsh-practical-tools/agent-optimization/probe` 的 `reset` / `stress` 写操作，供 E1 与 E9 压测使用。
- 专属 `rdt/mock-provider.ts` 保留以下触发标记供回归用例驱动：
  - `[RDT_FORCE_TURN_ERROR]`（E7 报错结束 Turn）
  - `[RDT_TOOL_STEP]`（E9 模型步进行中压测与真实工具调用）
  - `[RDT_PARALLEL_SHELL]`（E14 双 shell 并行验证）
  - `[RDT_TOOL_CALLS]`（配合 profile 目录 `tool-calls.json` 驱动 E10 工具调用）
  - `[RDT_CLASSIC_MARKDOWN]`（E13 经典 Markdown 排版样本）
  - 搜索演示自然语言提示（E12 展示会话）
- 新增与改造用例统一使用共享内联指令（`MOCK_TEXT:`、`MOCK_TOOL:`、`MOCK_ERROR:`、`MOCK_STEP`）构造，不再新增包专属触发标记。
- 涉及工具注册、影子、限制或包装变更时，运行 E1 与 E9，并将受影响的工具列入 `rdt/mock-provider.ts` 的 `toolStepCalls()`。

## A 装载

| 编号 | 驱动 | 断言 |
| --- | --- | --- |
| A1 | `rdt/run-test.ts` | 隔离不变量、宿主版本对齐、根行与 5 个功能行的 loader 条目存在且入口模块名正确，`disabled === false`，`fiber.state === 2` |
| A2 | `rdt/run-test.ts` | 已安装版本与 `dist/index.mjs` 哈希和工作区源码构建一致 |
| A3 | `rdt/run-test.ts` / `rdt/browser-test.ts` | `GET /api/dsh-practical-tools/status` 返回全部 15 项功能行与子能力布尔值且均为 `true` |
| A4 | `rdt/browser-test.ts` | `GET /api/dsh-practical-tools/agent-optimization/probe` 返回 `available:true`、活跃监听、事件、批次与功能计数，错误为 0 |

## B 后端路由

| 编号 | 请求 | 断言 |
| --- | --- | --- |
| B1 | `POST /api/dsh-practical-tools/sweep`，体为 `{}` | HTTP 400，`ok:false` |
| B2 | `POST /api/dsh-practical-tools/sweep`，体为 `{ "ids": [], "keepIds": [] }` | HTTP 200，`ok:true`，`archived/deleted/skipped/deferred/failed` 均为数字 |
| B3 | `GET /api/dsh-practical-tools/restart/info` | `pid`、`startedAt` 为数字，`runtime` 为 `web` 或 `desktop` |
| B4–B5 | 未声明子路径探测 | 返回 HTTP 404 |
| B6 | `GET /api/dsh-practical-tools/official-features` | HTTP 200，`ok:true`，六项功能明细与 `writable` 布尔值 |
| B7 | `GET /api/dsh-practical-tools/compaction-config` | HTTP 200，`ok:true`，`available:true`，含阈值与保留比例 |
| B8 | 官方插件配置页区块校验 | 配置页仅包含上下文压缩配置与关闭的插件配置两区块 |
| B9 | `GET /sidebar-file-tools/file` 与 `POST /ops/resolve`、`/ops/rename`、`/ops/delete` | 基于 `WorkspaceFileScope.roots` 解析工作区内相对路径 `README.md`，返回 `insideWorkspace:true` 与 `workspaceRoot`，且重命名/删除根目录返回 `workspace-root-protected` |
| B10 | 侧栏点击「清理会话」二次确认触发归档与日志清理 | 归档未置顶空闲会话并清理已归档日志目录，面板显示「已归档」或「已删除」计数且控制台零报错 |

B2 仅提交空 id 列表；清理操作会永久删除已归档会话，仅在隔离 profile 中执行。

## C 前端交互

| 编号 | 操作 | 断言 |
| --- | --- | --- |
| C1 | 打开 GUI，等待状态轮询挂载界面块，悬停并键盘聚焦两个侧栏按钮 | 侧栏存在 `button[aria-label="清理会话"]` 与 `button[aria-label="重启 DSH"]`，按钮无原生 `title`，图标无 SVG `<title>`，悬停与聚焦时提示在 150ms 内出现且与 `aria-label` 一致，悬停仅显示一个提示气泡且位于上方 |
| C2 | 分别悬停两个按钮 | 静止背景透明；悬停背景 alpha 均约为 0.12，差值小于 0.01，悬停提示位于上方 |
| C3 | 桌面端展开/收起左右侧栏及 390×844 抽屉 | `#dsh-perf-optimization-style` 存在；`wide` `animationName === 'none'`，主框架/抽屉/遮罩/右侧停靠 `transitionDuration === '0s'`；收起窄栏时底部动作区纵向排列且两个按钮提示位于右侧 |
| C4 | 前端操作全程收集控制台 | `console.error` 与 `pageerror` 均为零 |
| C5 | 打开文件页，比较未悬停与悬停文件行的 `::after`，移入 `@` 热区并点击 | 未悬停 `content` 为 `none`；悬停后为 `@` 且尺寸约 20px、紧邻名称、不改变布局；热区悬停变绿；点击保留选区与焦点并追加引用 |
| C6 | 悬停 `src` 文件夹行并点击 `@` 热区 | 插入 `src/` 引用，文件树行数与 `aria-expanded` 不变，主按钮仍可展开收起 |
| C7 | 文件行右键选择「添加到对话」 | 菜单保留原生项且「添加到对话」仅一项；引用写入并保留选区与聚焦 |
| C8 | 在搜索树与预览旁文件树悬停 `@` 并点击 | 两处均显示 `@` 伪元素、插入引用，当前标签不变 |
| C9 | 在 `B10`/`E12` 之后通过通用内联指令发送 `MOCK_TEXT:[<目录>](<目录>)` 并点击目录链接与再次点击，再发送 `MOCK_TEXT:[<文件>](<文件>)` 并点击文件链接 | 目录链接打开根目录匹配的目录浏览 Tab 且不出现文件预览 Tab；重复点击只聚焦已有目录 Tab 且 Tab 数不变；文件链接按宿主文本预览打开 `sample.ts`；侧栏保留该会话并在报告中标明供人工点击验证 |

## E 探针、配置与专项能力

| 编号 | 操作 | 断言 |
| --- | --- | --- |
| E1 | 重置探针后新建会话并发送 mock 消息，再重置并调用 `POST /agent-optimization/probe` 的 `stress` 100 轮 | 新会话影子计数增长；压力响应 `ok:true`，批次安排与刷新各 1，每项启用能力同步 1 次，`toolsChangeEvents >= 200`，`suppressedEvents > 0`，错误 0，影子全部复用且重建为 0，刷新最大耗时 < 250ms，同步最大耗时 < 200ms，临时工具清理 |
| E2 | 在会话中切到完全权限并确认风险，立即发送消息并等待挂载再发一轮，再切回工作区内修改发送消息 | 探针 `bashMounts` 与 `bashDecorations` 增长，切回后 `bashUnmounts` 增长；完全权限工具列表只含 `bash` 且无 `workdir`，切回后只含 `pwsh` 且无 `workdir`，包含 `change_workdir`，权限标签恢复 |
| E3 | 打开 Agent 优化配置面板，依次关闭「精简工具 Schema」与「允许Shell并行」后恢复并保存 | 面板含 6 个开关（第 4 行为「允许Shell并行」）与路径输入；单关保持监听并释放影子、双关活跃监听减 1，恢复后还原，profile 持久化 |
| E4 | 打开「体验优化」配置面板，关闭再开启「禁止过渡动画」并保存 | 面板含 9 个开关，依次为右栏能力增强、更宽的右栏、Shell 保持连接、禁止过渡动画、加载项目 Claude 技能、推理报错自动重试、非正常结束 Turn 允许 Fork、经典 Markdown 样式、快捷继续会话，且快捷继续会话说明仅描述空闲有消息会话显示继续按钮；关闭后 `#dsh-perf-optimization-style` 即时卸载且 `wide` 渐显恢复，同行其余开关保持开启；重新开启后恢复并截图 |
| E5 | 读取 Plugins 明细页全部功能行顺序与图标 | 严格按 `preset-lite`、`agent-optimization`、`experience-optimization`、`widgets`、`official-features` 排列，5 行图标均加载成功且 `src` 互不重复 |
| E6 | 打开「小工具」配置面板，关闭再开启「重启按钮」并保存 | 面板含 2 个开关；关闭后侧栏重启按钮即时消失且 `/restart/info` 返回 404，清理会话按钮保持可见，收起窄栏时清理会话入口仍带 `data-rail`、底部动作区纵向排列且提示位于右侧；重新开启后恢复 |
| E7 | 发送 `[RDT_FORCE_TURN_ERROR]` 验证 Turn 尾部 Fork 按钮，并在「体验优化」开关「非正常结束 Turn 允许 Fork」后点击分叉 | 开启时报错 Turn 的 Fork 按钮可用且不增删入口；关闭后恢复原生禁用态；重新开启后点击创建并打开继承上下文的子会话 |
| E8 | 打开「简洁模式」配置面板切换 `subagent` 与 `web` 开关、验证持久化并在新建简洁模式会话中核对工具清单与系统提示词 | 2 个开关默认开启且支持持久化与热更新；系统提示词不含 `@path` 条目，`subagent` 条目位于 `## Using your tools` 末尾；关闭开关后新建会话同步隐藏对应工具与指引 |
| E9 | 在标准模式与简洁模式各发送 `[RDT_TOOL_STEP]`；mock 写 `tool-step.ready` 后执行 100 轮 `stress`，再写 `tool-step.go` 放行两个模型步 | 每步批次刷新 1、错误 0、影子重建 0，耗时低于 E1 阈值；全部工具结果不含 `unknown tool`；`write`/`edit`/`glob`/`grep`/shell/`job_output` 结果正确且 `glob` 按 `path` 锚定 |
| E10 | 在工作区外创建带 `.gitignore`、pnpm 风格符号链接包（`node_modules/pkg`、`node_modules/@scope/sub`、`.pnpm` 内部互链）、非 `node_modules` 软链目录（`libs/shared`）、被忽略目录（`vendor/third-party/dist`）与 120 个文件的目录，写入 `tool-calls.json` 后在标准与简洁模式各发送 `[RDT_TOOL_CALLS]`，再在 PTC 模式经 `run_code` 调用 | 显式 `path` 搜索 `node_modules`、`node_modules/@scope`、`node_modules/.pnpm`、`libs` 与 `vendor/third-party` 命中全部预期逻辑路径与 `dist/` 产物且无 `.pnpm` 互链重复；常规目录 `grep` 仍跳过被 `.gitignore` 排除的 `dist/`；绝对路径模式、不存在的 `path` 与非法正则报错；空结果写明条件与范围；完整结果文件含 120 条；标准模式宿主工具指引各出现一次 |
| E11 | 在 Agent 优化配置面板关闭「更好的 grep & glob」并保存，执行压力与 `glob` 调用后重新开启并保存 | 关闭后剩余 3 个监听各同步 1 次，宿主 `glob` 对 `src/client/*.ts` 返回 `No files found`；重新开启后 4 个监听各同步 1 次且搜索恢复 |
| E12 | 在标准模式发送搜索演示自然语言提示，mock 按 `tool-calls.json` 真实调用 9 个 `glob` 与 `grep` | 最终回复列出全部 9 条结果（外部仓库、递归子目录、`include` 筛选、符号链接目录 `node_modules` 与 `libs` 的 `glob`/`grep`，以及被 `.gitignore` 忽略目录 `vendor/third-party` 含 `dist/` 的 `glob`/`grep`）；侧栏保留该会话供人工查看 |
| E13 | 在简洁模式发送 `[RDT_CLASSIC_MARKDOWN]`，校验对话区经典 Markdown 与轨迹页系统提示词/记录预览计算样式，并在「体验优化」开关「经典 Markdown 样式」 | 开启时 `#dsh-classic-markdown-style` 存在，对话区呈现经典排版，轨迹页维持宿主紧凑排版（`16/15/14px`、`600`、`13px` 正文、预览 `3px` 列表项间距）；关闭后即时卸载还原，重新开启恢复 |
| E14 | 在标准模式、简洁模式与 PTC 模式发送 `[RDT_PARALLEL_SHELL]` 并发触发两个 shell 调用，并在 Agent 优化关闭再恢复「允许Shell并行」 | 开启时三类会话双 shell 调用实际重叠并行执行；关闭后串行执行；重新开启后恢复并行执行 |
| E15 | 新建会话发送 `MOCK_TEXT:`、普通消息、连续两段 `MOCK_TOOL:read` 与未注册工具指令 | 定向文本与 `mock：已收到` 依次显示；多工具汇总含 `README.md` 与 `notes/hello.txt` 内容；未注册工具回复 `mock：工具不可用 (missing_tool)` |
| E16 | 在会话中展开右侧栏、拖拽右侧栏与左侧栏手柄，并在「体验优化」关闭再开启「更宽的右栏」 | 展开与拖宽右侧栏时中间列宽度不变、无遮罩且点击对话区右侧栏保持展开；拖到最宽时右侧栏左缘对齐左侧栏右缘；左侧栏拖宽后右侧栏即时收缩不越界；关闭后样式表、覆盖标记与不挤压表现全部恢复宿主默认，重新开启后恢复覆盖 |
| E17 | 通过通用内联指令验证空白会话、`MOCK_TEXT:` 长回复正常完成、15 秒等待命令（`MOCK_TOOL:pwsh {"command":"Start-Sleep -Seconds 15"}` / `MOCK_TOOL:bash {"command":"sleep 15"}`）中途点击「停止生成」中止、`MOCK_STEP` + `MOCK_TOOL:read` + `MOCK_ERROR:` 报错场景，在文本、中止与报错继续前上翻历史，并在「体验优化」关闭再开启「快捷继续会话」 | 空白会话保持禁用发送按钮且无继续三角；正常文本完成点击继续三角新增 `continue` 用户消息并产生新请求；文本、中止与报错继续点击后对话自动滚动到底部并保持底部跟随；运行中 15 秒等待命令手动中止与报错场景点击继续三角均显示「已请求继续生成」空继续回执并产生新请求；关闭开关后继续三角消失且发送按钮禁用，重新开启后恢复；报告中提供可直接粘贴的 15 秒中断验证命令 |

## D 本包宿主漂移断言

| 漂移点 | 事实 | 断言写法 |
| --- | --- | --- |
| 条目 id 前缀 | bundle 行在 loader 中可能带 `include:` 前缀 | 先按完整 id 查，再按 `:${行 id}` 后缀匹配 |
| `FiberState` | cordis 的 `const enum` 运行时无值 | 按序号判断：`2` 已激活，`3` 加载失败 |
| 状态路由缺 loader | 全部状态字段返回 `null` | 前端对 `null` 保持当前界面，不卸载块 |
| 客户端块键 | `sweeper`、`restart`、`perfOptimization` 等 | 与状态路由字段名一致，改名时两侧同步 |
| 侧栏样式选择器 | 宿主类名带哈希 | 性能优化样式使用稳定 `data-*` 与 `[class*="…"]` 语义锚点 |
| 输入框槽位 | 宿主 `conversation.composer.bar` 由 `@deepseek-ai/dsh-client-ui-conversation` 注册 | 继续按钮仅包装 `module` 匹配的条目，继续投影键为 `conversationContinuation` |
| 继续路由 | 宿主公开 `session.prompt` 拒绝非可继续报错会话的空请求；空闲 Agent 通过 `sessionController.resolveAgent` 与 `Agent.followup` 提交空 retry 用户消息 | 非 text 合成状态调用 `/api/dsh-practical-tools/continue-session`，按钮仍由宿主输入框投影驱动 |

## 本包热更新验证

1. 记录 GUI 进程号，确认根行与 5 个功能行已激活。
2. 修改 `src/client/locales.ts` 中 `action.label` 的文本。
3. 运行 `pnpm --filter dsh-plugin-practical-tool-bundle build`，等待宿主替换与前端轮询完成。
4. 在 GUI 中确认侧栏按钮的 `aria-label` 变为新文本，且 GUI 进程号不变、页面未刷新、会话可继续。
5. 还原文本并重新构建。
