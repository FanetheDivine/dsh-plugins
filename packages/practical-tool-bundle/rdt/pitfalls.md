# 常见问题

按「现象、原因、处理」排列。写断言或排查前先看一遍。

## 环境

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `setup-env.ts` 报版本锁定错误 | `package.json` 的 `@deepseek-ai/dsh-*` 版本不唯一，或 `RDT_DSH_VERSION` 与其不一致 | 确保 `package.json` 全部 `@deepseek-ai/dsh-*` 锁定同一确切版本，并移除不匹配的 `RDT_DSH_VERSION` |
| `setup-env.ts` 或 `register-workspace.ts` 报隔离校验失败 | `DSH_HOME` 指向 `~/.dsh`，或测试工作区与插件仓库/worktree 重叠 | 使用 `setup-env.ts` 生成的默认临时目录，勿将仓库目录作为工作区 |
| 本地宿主启动报 `user patch-layer watching requires the Cordis HMR service` | 旧版宿主的依赖按 caret 范围解析到之后发布的不兼容版本 | `setup-env.ts` 用 `npm i --before=<宿主发布时间>` 安装。手动安装时同样加这个参数 |
| 驱动报缺少 `--profile` / `--state` 或状态文件不存在 | 未传入 `setup-env.ts` 生成的 `profile` 或状态 JSON 路径 | 先运行 `node .agents/skills/real-device-test/scripts/setup-env.ts --json` 取得 `profile` 与 `stateFile`，后续命令默认传入 `--profile <PROFILE>`，自定义目录使用正斜杠 `--state "<STATE_FILE>"` |
| 启动报 `.credentials.yaml must be a string` | 旧版宿主读取了新版宿主写的凭据文件 | 隔离配置把 `credentials.path` 指向独立 profile 目录 |
| 旧版宿主报 `profile does not exist` | 旧版没有 `--from-default-profile` | `setup-env.ts` 按 web 模板写 profile 的 `package.json` 并声明 `"type": "module"` |
| mock provider 加载失败 | 旧版 loader 不接受裸路径 | 插件行的 `name` 用 `file:///` 开头的 URL |
| GUI 期望端口被占用 | 其他进程正在监听该端口 | `gui-up.ts` 检测占用后自动回退到 `--port 0`，并将实际 `guiPort` 写回状态文件 |
| 首次隔离宿主安装耗时较长 | 宿主依赖数百个包 | 首次在临时缓存目录安装需等待拉取，同版本后续复用 `<RDT_HOST_CACHE>/dsh-<版本>` |

## 宿主契约

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| loader 中按行 id 找不到条目 | bundle 行带组路径前缀，例如 `include:widgets` | 先按完整 id 查，再按 `:${行 id}` 后缀匹配 |
| `entry.fiber.state` 判断失效 | `FiberState` 是 `const enum`，运行时没有值 | 按序号：`2` 已激活，`3` 加载失败 |
| 状态路由字段都是 `null` | 宿主 loader 服务不可用 | 确认 `ctx.get('loader')`；前端对 `null` 保持当前界面 |
| 状态路由某项为 `false` | 该行被停用，或 fiber 未进入 ACTIVE | 查 profile 的 `cordis.patch.yml` 与行入口的 `apply` |
| 工作区报 `missing or foreign unit header`，会话控制器等服务一直等待 | `workspace.json` 的 `version` 写在了顶层 | 写成 `unit: { name: 'workspace', version: 2 }` |
| GUI 停在「正在加载工作区」 | `workspace.json` 的路径或时间戳格式错误 | Windows 下 `path` 用反斜杠绝对路径，POSIX 用原生绝对路径，时间戳用 ISO 字符串 |
| 驱动找不到 `lib/profile-boot.js` | 旧版宿主只提供带 hash 的文件名 | `run-test.ts` 按导出的 `runProfile` 查找 |
| 工具调用报 `unknown tool "<name>"`，而请求工具列表含该工具 | 模型步进行中影子对象引用发生变化，未通过宿主 `ToolStep` 校验 | 用 E9 复现，核对 `canReuseToolShadow()` 与源快照字段 |
| mock 按最后一条 user 消息匹配标记失败 | 宿主在用户消息后追加 `system-reminder` 消息 | 从后往前查找含标记的 user 消息 |

## 路由与认证

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| Node 直接请求 `/api/dsh-practical-tools/*` 返回 401 | 路由位于宿主的 `/api` 认证围栏内 | 在已登录页面内 `fetch`，或通过 `gui-up.ts` 写入状态文件的 `guiUrl` 打开页面 |
| 页面内 `fetch('/api/...')` 返回 401 | 页面未从 `gui-up.ts` 生成的带 token 地址打开 | 用 `guiUrl` 打开，不要手输端口 |
| 清理路由返回 503 | Workspace registry 尚未就绪 | 等 GUI 完成加载再执行 B2 |
| 清理路由删除范围超出预期 | 清理会归档未置顶会话并永久删除全部已归档日志 | 只在 `setup-env.ts` 创建的隔离 profile 中执行 |
| `restart/info` 缺少 `runtime` | 宿主版本早于运行形态字段 | 按 `web` 处理，或先升级本地宿主 |

## 热更新

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 构建后插件行为不变 | profile 不是链接安装，或 `cordis.patch.yml` 缺 `hmr` 条目 | 确认 `node_modules/<插件>` 指向仓库；确认补丁含 `- id: hmr` 与 `root: ["<repo>/dist"]` |
| 构建后插件不可用 | 新产物导入或启动失败 | 修正代码后重新构建，HMR 会再次导入并恢复 |
| 构建后毫无变化 | 只改了 `src`，没有构建 | 运行 `pnpm build` 或保持 `pnpm dev` 运行 |
| 修改 mock 后 GUI 行为不变 | GUI 进程持有已加载的模块 | 运行 `node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE> --restart` 重启隔离 GUI，并在验证通过后向用户提供新的 `guiUrl` |
| 前端改动不生效 | 宿主轮询产物有延迟，或 `dist/client.js` 未更新 | 等待数秒；确认构建产物已更新 |
| 仓库在点目录下时监听不到 | HMR 默认忽略 `**/.*` | 把仓库放在不含点目录的路径，或在 `hmr` 配置中调整 `ignored` |
| 同一轮里手工改过 `cordis.patch.yml` | 宿主按补丁重新组合，可能重载插件 | 补丁改动后按新配置重跑用例 |

## 浏览器

`browser-test.ts` 用 Playwright 驱动无头 Chrome。定位依据：

| 元素 | 定位方式 |
| --- | --- |
| 清理会话按钮 | `button[aria-label="清理会话"]` |
| 重启按钮 | `button[aria-label="重启 DSH"]` |
| 性能优化样式表 | `document.getElementById('dsh-perf-optimization-style')` |
| 侧栏渐变与过渡 | `getComputedStyle(...).animationName` 与 `transitionDuration` |
| 悬停底色 | `getComputedStyle(button).backgroundColor` 的 alpha |
| 控制台异常 | `page.on('console')` 的 error 与 `page.on('pageerror')` |

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 打开 GUI 先出现「预览版说明」或「内测声明」弹窗 | 欢迎弹窗只在配置的版本号与宿主常量完全一致时隐藏 | `setup-env.ts` 从宿主读取该常量写入配置；`browser-test.ts` 会自动点「继续」 |
| 找不到两个侧栏按钮 | 状态路由未回答 `true`，界面块尚未挂载 | 等一个 3 秒轮询周期；检查 A3；确认行 fiber 已激活 |
| 按钮存在但标签不是中文 | 宿主 locale 为英文，`aria-label` 取自英文字典 | 让 profile 使用中文 locale，或按 `locale/<语言>.json` 调整选择器 |
| 侧栏渐显或过渡断言失败 | 宿主改版了 `AppFrame`/`SidebarRoot`/`SidebarRight` 属性或类前缀 | 对照宿主 DOM 更新 `src/client/perf-optimization.ts` 的 `PERF_OPTIMIZATION_CSS` |
| 悬停 alpha 不是 0.12 | 按钮改用了别的悬停底色 | 对照 `src/client/widgets.tsx`、`src/client/sweeper.tsx` 与 `src/client/restart.tsx` |
| GUI 每次启动 token 不同 | token 每次轮换 | `gui-up.ts` 将最新 `guiUrl` 写回状态 JSON，`browser-test.ts` 自动读取 |
| 旧版宿主日志里没有 token | 旧版默认不启用访问令牌 | `gui-up.ts` 直接使用日志中的地址 |
| 打开页面返回 401 | 未带 token 访问 | 通过 `gui-up.ts` 写入状态文件的 `guiUrl` 访问 |
| 冷启动超过 30 秒 | 首次启动加载较多插件 | 调大 `RDT_GUI_WAIT` |
| 启动报 `URL.canParse is not a function` | Playwright 在旧版 Node 下的内部调用 | 使用 Node 24.9 及以上 |
