# 用例推导与报告

功能会变化，用例每轮现场推导。

## 推导方法

1. 列出改动：

   ```sh
   git log <上个 tag>..HEAD --oneline
   ```

   结合 CHANGELOG 判断每个改动是否涉及宿主交互：
   - loader 行与状态路由。
   - HTTP 路由注册与请求处理。
   - 前端槽位、计算样式与页面标记。
   - 宿主服务调用，例如 `loader`、`workspaceRegistry`、`webServer`、`skills`。
2. 按四类落用例：
   - A 装载：根行与五行是否激活，状态路由与探针是否如实回答。
   - B 后端：各功能路由的回答与错误分支。
   - C 前端：侧栏按钮、悬停样式、侧栏无渐变。
   - D 漂移：宿主条目 id、`FiberState` 数值、路由认证围栏。
3. 后端用例在已登录页面内用同源 `fetch` 执行，复用 GUI 的认证。
4. 前端用例同时使用元素断言、计算样式与截图。
5. mock provider 默认返回固定文本。需要定向回复或调用宿主真实工具时，优先使用 `MOCK_TEXT:` 与单/多段 `MOCK_TOOL:` 内联指令（见 [SKILL.md](../SKILL.md#控制模型响应内联指令)）；既有触发标记继续用于专门的真机回归用例。
6. 改动涉及工具注册、影子、限制或包装时，MUST 运行 E1 与 E9，并把受影响的工具加入 `mock-provider.ts` 的 `toolStepCalls()`。
7. 需要验证工具参数与结果时，把调用列表写入 profile 目录的 `tool-calls.json`，再发送 `[RDT_TOOL_CALLS]` 消息。

## 当前用例

### A 装载

| 编号 | 驱动 | 断言 |
| --- | --- | --- |
| A1 | `run-test.ts` | 隔离不变量、宿主版本对齐、根行与全部功能行的 loader 条目存在且入口模块名正确，`disabled === false`，`fiber.state === 2` |
| A2 | `run-test.ts` | 已安装版本与 `dist/index.mjs` 哈希和仓库一致 |
| A3 | `run-test.ts` / `browser-test.ts` | 已删除行（含 6 个已合并旧行与 `mobile-touch-ui`）不在 loader；`GET /api/dsh-practical-tools/status` 返回 12 项行与子能力布尔值且均为 `true` |
| A4 | `browser-test.ts` | `GET /api/dsh-practical-tools/agent-optimization/probe` 返回 `available:true`、活跃监听、事件、批次与功能计数，错误为 0 |

### B 后端路由

| 编号 | 请求 | 断言 |
| --- | --- | --- |
| B1 | `POST /api/dsh-practical-tools/sweep`，体为 `{}` | HTTP 400，`ok:false` |
| B2 | 同路由，体为 `{ "ids": [], "keepIds": [] }` | HTTP 200，`ok:true`，`archived/deleted/skipped/deferred/failed` 均为数字 |
| B3 | `GET /api/dsh-practical-tools/restart/info` | `pid`、`startedAt` 为数字，`runtime` 为 `web` 或 `desktop` |
| B4 | `GET /api/dsh-practical-tools/mobile.css` | 状态 404 |
| B5 | `GET /api/dsh-practical-tools/lark-super-agent/status` | 状态 404 |
| B6 | `GET /api/dsh-practical-tools/official-features` | 状态 200，`ok:true`，六项功能明细与 `writable` 布尔值 |
| B7 | `GET /api/dsh-practical-tools/compaction-config` | 状态 200，`ok:true`，`available:true`，含阈值与保留比例 |
| B8 | `GET /api/dsh-practical-tools/worktree-config` 与官方插件配置页 | 路由状态 404；官方插件配置页仅含上下文压缩配置与关闭的插件配置两区块，无 Worktree 区块 |
| B9 | `GET /sidebar-file-tools/file` 与 `POST /ops/resolve`、`/ops/rename`、`/ops/delete` | 基于 `WorkspaceFileScope.roots` 正确解析工作区内相对路径 `README.md`，返回 `insideWorkspace:true` 与 `workspaceRoot`，且重命名/删除根目录均返回 `workspace-root-protected` |
| B10 | 侧栏点击「清理会话」二次确认触发归档与日志清理 | 归档未置顶空闲会话并清理已归档日志目录，面板显示「已归档」或「已删除」计数且控制台零报错 |

B2 只提交空 id 列表。清理会永久删除已归档会话，真机只在一次性 profile 中执行；不要在真实 profile 上跑。

### C 前端

| 编号 | 操作 | 断言 |
| --- | --- | --- |
| C1 | 打开 GUI，等待状态轮询挂载界面块 | 侧栏存在 `button[aria-label="清理会话"]` 与 `button[aria-label="重启 DSH"]` |
| C2 | 分别悬停两个按钮 | 静止背景透明；悬停背景的 alpha 都约为 0.12，彼此相差小于 0.01 |
| C3 | 桌面端展开/收起左右侧栏及 390×844 抽屉 | `#dsh-perf-optimization-style` 存在、无 `data-dsh-mobile-css`；`wide` `animationName === 'none'`，主框架/抽屉/遮罩/右侧停靠 `transitionDuration === '0s'` |
| C4 | 前端操作全程收集控制台 | `console` 的 error 与 `pageerror` 均为零 |
| C5 | 打开文件页，比较未悬停与悬停文件行的 `::after`，再把指针移入 @ 热区并点击 | 未悬停 `content` 为 `none`；悬停后为 `@` 且尺寸约 20px、紧邻名称、不改变布局；热区悬停变绿；点击保留选区与焦点并按顺序追加引用 |
| C6 | 悬停 `src` 文件夹行并点击 @ 热区 | 插入 `src/` 引用，文件树行数与 `aria-expanded` 不变，主按钮仍可展开收起 |
| C7 | 文件行右键选择「添加到对话」 | 菜单保留原生项且「添加到对话」仅一项；引用写入并保留选区与聚焦 |
| C8 | 在搜索树与预览旁文件树悬停 @ 并点击 | 两处均显示 @ 伪元素、插入引用，当前标签不变 |

### E 探针与配置

| 编号 | 操作 | 断言 |
| --- | --- | --- |
| E1 | 重置探针后新建会话并发送 mock 消息，再重置并调用 `POST /agent-optimization/probe` 的 `stress` 100 轮 | 新会话影子计数增长；压力响应 `ok:true`，批次安排与刷新各 1，每项启用能力同步 1 次，`toolsChangeEvents >= 200`，`suppressedEvents > 0`，错误 0，影子全部复用且重建为 0，刷新最大耗时 < 250ms，同步最大耗时 < 200ms，临时工具清理 |
| E2 | 在会话中切到完全权限并确认风险，立即发送一轮消息后等待挂载再发送一轮，最后切回工作区内修改并发送消息 | 探针 `bashMounts` 与 `bashDecorations` 增长，切回后 `bashUnmounts` 增长；立即发送与挂载后的请求工具列表只含 `bash` 且不含 `workdir`，切回后只含 `pwsh` 且不含 `workdir`，请求含 `change_workdir`，权限标签恢复 |
| E3 | 打开 Plugins 页Agent优化配置面板，关闭再开启精简工具 Schema 并保存 | 面板有五个开关与路径输入；关闭后 `activeListeners` 减 1 且 `slimShadowsReleased` 增长；重新开启后恢复；profile 补丁持久化且不残留关闭值 |
| E4 | 打开 Plugins 页「体验优化」配置面板，关闭再开启「禁止过渡动画」并保存 | 面板有 6 个开关；关闭后 `#dsh-perf-optimization-style` 即时卸载且 `wide` 渐显恢复，同行其余开关保持开启；重新开启后恢复，截图留存 |
| E6 | 打开 Plugins 页「小工具」配置面板，关闭再开启「重启按钮」并保存 | 面板有 2 个开关；关闭后侧栏重启按钮即时消失且 `/restart/info` 返回 404，清理会话按钮保持可见；重新开启后恢复，截图留存 |
| E5 | 读取 Plugins 明细页全部功能行顺序与图标 | 严格按 `preset-lite`、`agent-optimization`、`experience-optimization`、`widgets`、`official-features` 排列，5 行图标均加载成功且 `src` 互不重复，截图留存 |
| E7 | 发送触发报错结束的 mock 消息验证 Turn 尾部 Fork 按钮可用性，在「体验优化」关闭再开启「非正常结束 Turn 允许 Fork」并点击分叉 | 开启时报错 Turn 的 Fork 按钮无 `data-unavailable`/`aria-disabled` 且不新增其他入口；关闭后恢复原生禁用态；重新开启后可点击创建并打开继承上下文的子会话，截图留存 |
| E9 | 在标准模式与简洁模式各发送一条 `[RDT_TOOL_STEP]` 消息；mock 写入 `tool-step.ready` 后，执行 100 轮 `stress`，再写入 `tool-step.go` 放行工具调用，共两个模型步 | 每步批次刷新 1、错误 0、影子重建 0，刷新最大耗时 < 250ms，同步最大耗时 < 200ms；全部工具结果不含 `unknown tool`；`write` 与 `edit` 写入正确内容，`glob`、`grep` 与 shell 返回预期结果，`glob` 按 `path` 锚定 |
| E10 | 在工作区外创建带 `.gitignore`、pnpm 风格符号链接包（`node_modules/pkg`、`node_modules/@scope/sub`、`.pnpm` 内部互链）、非 `node_modules` 软链目录（`libs/shared`）、被忽略目录（`vendor/third-party/dist`）与 120 个文件的目录，写入 `tool-calls.json` 后在标准模式与简洁模式各发送一条 `[RDT_TOOL_CALLS]` 消息，再在 PTC 模式经 `run_code` 调用 | 显式 `path` 搜索 `node_modules`、`node_modules/@scope`、`node_modules/.pnpm`、`libs` 与 `vendor/third-party` 命中全部预期逻辑路径与 `dist/` 产物且无 `.pnpm` 互链重复；常规目录 `grep` 仍跳过被 `.gitignore` 排除的 `dist/`；绝对路径模式、不存在的 `path` 与非法正则报错；空结果写明条件与范围；完整结果文件含 120 条；标准模式的宿主工具指引各出现一次 |
| E12 | 在标准模式发送“演示更好的 grep 与 glob”自然语言提示，mock 按 `tool-calls.json` 真实调用 9 个工具 | 结果分别匹配外部仓库的 `src/client/*.ts`、子目录 `client/**/*.ts`、`grep` 的 `include` 筛选、符号链接目录（`node_modules` 与非 `node_modules` 的 `libs`）的 `glob`/`grep` 搜索，以及被 `.gitignore` 忽略目录（`vendor/third-party` 含 `dist/`）的 `glob`/`grep` 搜索；最终回复列出全部 9 条结果；侧栏只保留该会话供人工查看，报告记录侧栏条目 |
| E11 | 在 Agent 优化配置面板关闭「更好的 grep & glob」并保存，执行压力与 `glob` 调用后重新开启并保存 | 关闭后剩余三个监听各同步 1 次，宿主 `glob` 对 `src/client/*.ts` 返回 `No files found`；重新开启后四个监听各同步 1 次且搜索恢复 |
| E13 | 在简洁模式发送 `[RDT_CLASSIC_MARKDOWN]`，校验对话区经典 Markdown、轨迹页系统提示词（`.markdownPayload`）与记录预览（`.markdownPreview`）计算样式，并在「体验优化」关闭再开启「经典 Markdown 样式」 | 开启时对话区恢复经典排版，轨迹页系统提示词与记录预览维持宿主 `16/15/14px`、`600` 紧凑标题、`13px` 正文与预览 `3px` 列表项间距；关闭后即时卸载并还原宿主默认样式，重新开启后恢复并截图留存 |
| E15 | 新建会话发送 `MOCK_TEXT:`、普通消息、连续两段 `MOCK_TOOL:read` 与未注册工具指令 | 定向文本与 `mock：已收到` 依次显示；多工具汇总含 `README.md` 与 `notes/hello.txt` 内容；未注册工具回复 `mock：工具不可用 (missing_tool)` |

### D 宿主漂移

| 漂移点 | 事实 | 断言写法 |
| --- | --- | --- |
| 条目 id 前缀 | bundle 行在 loader 中可能是 `include:<行 id>` | 先按完整 id 查，再按 `:${行 id}` 后缀匹配 |
| `FiberState` | cordis 的 `const enum` 运行时没有值 | 用序号判断：`2` 已激活，`3` 加载失败 |
| 状态路由缺 loader | 八项都回答 `null` | 前端对 `null` 保持当前界面，不卸载块 |
| 客户端块键 | `sweeper`、`restart`、`perfOptimization` 等 | 与状态路由的行名一致，改名时两侧同步 |
| 侧栏样式选择器 | 宿主类名带哈希 | 性能优化样式使用稳定 `data-*` 与 `[class*="…"]` 语义锚点 |

## 新增用例

- loader 或产物断言：在 `run-test.ts` 中加一个 `check('<编号> <名称>', fn)`。
- 路由断言：在 `browser-test.ts` 中加一个 `check`，用页面内 `api()` 发起同源请求。
- 前端断言：在 `browser-test.ts` 中加一个 `check`，并在 SKILL.md 阶段 3 的表格中加一行。
- 定向回复与工具调用：优先使用内联控制指令 `MOCK_TEXT:` 与单/多段 `MOCK_TOOL:`，在 GUI 人工审查时由用户直接输入。
- 超出单 turn 内联控制的模型行为：在 `mock-provider.ts` 或 `mock-directive.ts` 中扩展自定义规则。
- 既有 RDT 触发标记保留给专门回归用例；新增通用控制优先使用内联指令，并只调用宿主真实工具。

## 热更新验证

每次真机至少做一次，步骤固定：

1. 记录 GUI 进程号，确认根行与五行已激活。
2. 修改 `src/client/locales.ts` 中 `action.label` 的文本。
3. 运行 `pnpm build`，等待宿主替换与前端轮询完成。
4. 在 GUI 中确认侧栏按钮的 `aria-label` 变为新文本。
5. 断言：GUI 进程号不变；页面没有刷新；会话可继续。
6. 还原文本并重新构建。

报告里单列一节记录结论与截图。

## 常用断言依据

| 依据 | 获取方式 |
| --- | --- |
| 行状态 | `entry.options.name`、`entry.disabled`、`entry.fiber.state` |
| 状态路由 | 页面内 `fetch('/api/dsh-practical-tools/status')` |
| 路由回答 | 页面内 `fetch` 的状态码、`content-type` 与 JSON 体 |
| 性能优化生效 | `#dsh-perf-optimization-style`、`getComputedStyle(...).animationName` 与 `transitionDuration` |
| 悬停样式 | `getComputedStyle(button).backgroundColor` |
| 前端异常 | `page.on('console')` 的 error 与 `page.on('pageerror')` |

## 报告结构

全部用例通过后保留隔离 GUI 运行，并在报告中填写「人工审查」一节。

`browser-test.ts` 在隔离 profile 目录生成 `report.md`。

```markdown
# 真机测试报告 <插件版本> <commit>

## 环境
- 宿主版本：
- profile：
- 隔离 DSH_HOME：
- 隔离测试工作区：
- 浏览器：

## 人工审查
- 隔离 GUI URL：
- 状态文件：
- 审查结束后清理命令：`node .agents/skills/real-device-test/scripts/gui-down.ts --profile <PROFILE> --clean`（自定义目录使用 `--state "<STATE_FILE>"`）

## A 装载
| 用例 | 结果 | 关键断言 |

## B 后端路由
| 用例 | 结果 | 关键断言 |

## C 前端
| 用例 | 结果 | 截图 |

## D 宿主漂移
| 漂移点 | 结果 | 依据 |

## 热更新验证
| 项目 | 结果 | 依据 |

## 发现的问题

## 产物
- results.json、browser-results.json、report.md、截图路径、requests.jsonl、gui-run.log
```
