# 本包真机常见问题

仅记录 `dsh-plugin-practical-tool-bundle` 独有的宿主契约、路由与浏览器排障条目。

## 宿主契约

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| loader 中按行 id 找不到条目 | bundle 行带组路径前缀（如 `include:widgets`） | 先按完整 id 查找，再按 `:${行 id}` 后缀匹配 |
| `entry.fiber.state` 判断失效 | `FiberState` 是 `const enum`，运行时无值 | 按序号判断：`2` 已激活，`3` 加载失败 |
| 状态路由字段全为 `null` | 宿主 loader 服务不可用 | 确认 `ctx.get('loader')`；前端对 `null` 保持当前界面 |
| 状态路由某项为 `false` | 该行被停用或 fiber 未进入 ACTIVE | 检查 profile 的 `cordis.patch.yml` 与对应行入口 `apply` |
| 工具调用报 `unknown tool "<name>"` 且请求工具表含该工具 | 模型步进行中影子对象引用变化，未通过宿主 `ToolStep` 校验 | 用 E9 复现，核对 `canReuseToolShadow()` 与源快照字段 |

## 路由与认证

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| Node 直接请求 `/api/dsh-practical-tools/*` 返回 401 | 路由位于宿主 `/api` 认证围栏内 | 在已登录页面内用同源 `fetch` 访问 |
| 清理路由返回 503 | Workspace registry 尚未就绪 | 等待 GUI 完成加载后再执行 B2 |
| 清理路由删除范围超出预期 | 清理会归档未置顶会话并永久删除已归档日志 | 仅在隔离 profile 中执行 |
| `restart/info` 缺少 `runtime` | 宿主版本早于运行形态字段 | 按 `web` 处理，或先升级本地宿主 |

## 浏览器选择器与样式

| 元素 | 定位方式 |
| --- | --- |
| 清理会话按钮 | `button[aria-label="清理会话"]` |
| 重启按钮 | `button[aria-label="重启 DSH"]` |
| 性能优化样式表 | `document.getElementById('dsh-perf-optimization-style')` |
| 侧栏渐变与过渡 | `getComputedStyle(...).animationName` 与 `transitionDuration` |
| 悬停底色 | `getComputedStyle(button).backgroundColor` 的 alpha |

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 找不到两个侧栏按钮 | 状态路由未返回 `true`，界面块尚未挂载 | 等待轮询周期、检查 A3 并确认行 fiber 已激活 |
| 按钮存在但标签非中文 | 宿主 locale 为英文，`aria-label` 取自英文字典 | 让 profile 使用中文 locale，或按 `locale/<语言>.json` 调整选择器 |
| 侧栏渐显或过渡断言失败 | 宿主调整了 `AppFrame`/`SidebarRoot`/`SidebarRight` 属性或类前缀 | 对照宿主 DOM 更新 `src/client/perf-optimization.ts` 的 `PERF_OPTIMIZATION_CSS` |
| 悬停 alpha 偏离 0.12 | 按钮改用了其他悬停底色 | 对照 `src/client/widgets.tsx`、`src/client/sweeper.tsx` 与 `src/client/restart.tsx` |
