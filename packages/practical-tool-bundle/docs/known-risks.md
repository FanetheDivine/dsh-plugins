# 已知风险

## 本包宿主版本与 peerDependencies

- 本包在 `peerDependencies` 中为 9 个 `@deepseek-ai/dsh-*` 声明 `>=<锁定版本>` 范围；DSH 插件管理器按 `includePrerelease` 规则检查并接受锁定版本及更高版本。
- 版本范围只决定宿主是否接受插件，不保证宿主 API 兼容。升级 DSH 后可能因接口变化导致装载失败、状态路由报错、界面不显示或功能异常，各功能行依赖的宿主接口见下文。

## 宿主 glob 与 grep 核对

宿主 `glob` 与 `grep` 的 `pattern` 与 `include` 相对会话工作目录匹配，`path` 只限定搜索范围。本包 Agent 优化行的 `betterSearch` 能力重新实现这两个工具，使二者相对 `path` 匹配。

每次更新 `@deepseek-ai/dsh` 版本时核对新版本 `@deepseek-ai/dsh-tool-fs-search` 的实现：

1. 阅读 `runRipgrep`、`buildGlobCommand` 与 `buildGrepCommand`，确认 ripgrep 的工作目录与 `path` 的传递方式。
2. 运行本包的真机用例 E11（关闭 Agent 优化中的「更好的 grep & glob」开关并断言宿主 `glob` 的当前行为）。
3. 按结论处理：
   - 宿主已相对 `path` 匹配：移除「更好的 grep & glob」能力、Agent 优化配置项 `betterSearch`、对应源码、测试、文档与真机用例，并删除本节。
   - 宿主行为保持现状：核对该能力依赖的宿主导出，并通过真机用例 E10。

## loader 内部 API

- 聚合状态路由与官方功能状态读取 `loader.entries()` 的 `disabled` 与 fiber 状态；这两项属于 loader 内部结构。
- 宿主升级后字段可能变化，表现是状态路由判断错误：界面该出现时没有出现，或该消失时没有消失。
- 条目 id 的组路径前缀由 loader 决定，当前是 `include:<行 id>`；前缀风格变化时按最后一段匹配仍然有效，同名行会取第一个匹配。
- `FiberState` 在运行时不存在，代码按序号 1/2 判断，改动需要同步核对 cordis 的枚举顺序。

## 官方功能管理

- 本行通过宿主 `pluginManager.setPluginEnabled` 直接修改当前 profile 的 `cordis.patch.yml`；无 profile 或未挂载 `pluginManager` 的运行模式退化为只读查看。
- 停用本行或卸载本包不会自动回滚已写入 `cordis.patch.yml` 的禁用条目，用户需通过面板重新打开或手动编辑 profile 补丁恢复。
- `plan`（`ui-plan`）与 `present`（`deliverable-file-references`）只停用宿主层行，改不了 `standard`/`ptc` 预设声明中直接挂载的 `/plan`、`exit_plan_mode` 与 `present` 工具。
- `goal` 宿主行被官方预设强依赖，实测停用会导致 `standard`/`ptc` 官方预设 `broken`，因此不纳入受管清单。
- `workspace-dependencies` 在 bundle 层使用 `!!js` 条件表达式，本行在恢复启用时通过删除 profile 覆写避免误写 `disabled: false`；若用户在外部手写了 `disabled: false`，需手动清理。
- 未开启 HMR 的 profile 在切换后需重启 DSH 生效；高优先级覆盖层（home patch 或 `--patch`）优先于 profile 补丁。

## 简洁模式预设

- lite 的模块清单是官方 standard 的子集，宿主升级后需要核对新增工具与配置变化。
- `lite-send-message` 复制官方 `send_message` 的参数与执行语义，宿主改动时需要同步。
- 完整系统提示词通过宿主 `systemPrompt.section({ complete: true })` 接管静态段，并依赖宿主完整保留动态 `contexts`；宿主调整 `complete` 行为或同预设引入第二个 `complete` 段时会触发冲突，修改提示词需同步测试与文档。
- 工具描述覆写依赖预设作用域 `ctx.tools.setRoot()` 与属性描述符实时访问器，与宿主 `exec-host-policy` 的 `setHosts()` 及 `copyDefinition()` 协同；宿主调整根注册表解析顺序或移除描述符复制语义时需同步核对。
- 预设改动只影响新建会话。
- 热替换本包时，重复预设 id 会保留旧注册并记录 warning，新注册在重启后生效。

## Agent优化

- 配置面板与热切换依赖宿主 `Config` schema 的 `volatile` 字段投影、`plugins.row.config` 槽位、`props.form` 修订栅栏写入与 `loader/volatile-update` 事件；宿主调整 schema 格式、配置命名空间、volatile 更新语义或行槽位时，面板可能不可用或保存后不生效。
- 探针路由与压力动作依赖宿主 `agents` 服务、Agent 作用域 `tools.register()` 的输出声明校验与同步 `tools/change` 语义；宿主调整工具定义契约时 `stress` 返回错误且不修改插件状态。探针只记录计数与耗时，不保存会话正文；`stress` 仅在 `DSH_PRACTICAL_TOOLS_PROBE=1` 时开放，默认返回 403。
- 宿主 `tools/change` 监听绑定在根行上下文，生命周期覆盖能力子插件热切换；根行停用期间行内能力与探针订阅一并释放。宿主调整事件作用域或 Cordis 代理原始对象符号时，需要重新核对代理身份与监听绑定。
- 完全权限切换后的首轮请求依赖 `sandbox/mode` 事件在组装工具列表前触发，并在同步阶段隐藏 `pwsh`；若宿主在发出权限事件前已固定当轮工具列表，新工具列表从下一轮生效。受限模式下 Git Bash 与 Windows 沙箱不兼容，插件保留 `pwsh`。
- 工具变更协调器依赖宿主 `tools.register()`、释放函数与 `tools.restrict()` 在调用栈内同步发出 `tools/change`；宿主改为异步发事件时，自写入屏蔽与合批窗口可能失配，需要同步核对。
- 精简工具 Schema 在所有原生会话中按权限模式无条件清理沙箱提权参数、`bash`/`pwsh` 的 `description` 与 `workdir` 参数、对应顶层描述引导句及运行期残留入参；该能力依赖宿主 `dsh-tool-bash`/`dsh-tool-pwsh` 不强制校验描述参数、`dsh-client-ui-tool` 通过 `block.meta.cwd` 识别一次性终端卡片，以及 `agent/created`、`agent/disposed`、`tools/change`、`tools.getRegistration()`、`agent.ctx.tools.register()` 的作用域覆盖与同步复用语义和与 `bashInsteadOfPwsh` 共享的 `WeakMap` 可逆原地补丁（未变更底层定义时在单次同步调用栈内复注册原影子实例，依赖宿主 `ToolStep`、预设工具根与 `exec-host-policy` 的对象引用 `WeakMap` 缓存）；宿主升级调整上述契约时需同步核对。
- 精简工具 Schema 通过匹配模块名 `/tool-(?:executor|registry)-(?!native\b)/` 跳过 PTC 等自定义执行器预设；第三方自定义执行器不遵循该命名规则时可能被误识别为 native。
- Agent 优化中的「更好的 grep & glob」能力依赖宿主 `@deepseek-ai/dsh-tool-fs-search` 的导出函数、`runRipgrep` 读取 `workingDirectory.ensure()` 的方式，以及 `paths`、`matches` 与 `origin` 契约。宿主升级时按 [宿主 glob 与 grep 核对](#宿主-glob-与-grep-核对) 核对。
- Agent 优化中的「更好的 grep & glob」在远程执行主机上使用宿主实现，`pattern` 与 `include` 相对该主机的会话工作目录匹配。
- Agent 优化中的「更好的 grep & glob」在缺省 `path` 时不进入符号链接目录，且 `grep` 跳过隐藏文件与 `.gitignore` 排除的文件；显式传入 `path` 时通过有界 BFS（默认最多扫描 512 个目录、最大深度 4）发现符号链接/联接点子目录，仅处理软链目录（不含软链文件），并跳过同可见度内部互链以防止类似 `.pnpm` 的多倍重复膨胀；`grep` 在显式 `path` 命中祖先忽略规则时通过 `--no-ignore-parent` 解除祖先忽略文件，仍遵守目标目录内部自身的忽略文件并跳过未显式指定的内部隐藏子目录。
- 后台任务等待规范按段名 `tool:jobs` 定位宿主提示，判定依赖装配上下文的 `toolStep.declarations` 与 PTC 会话的 `tools:sdk` 段工具声明（含 `tools.<name>:` 签名行）；宿主升级改段名、绑定声明格式或旁路装配契约时需同步核对。
- `job_output` 影子依赖宿主 `tools.getRegistration()`（缺失时依次回退 `tools.registered()` 与 `tools.get()`）、`agent.ctx.tools.register()`、`agent/created`、`agent/disposed`、`tools/change` 以及 `wait`/`timeout_ms` 参数名；预设声明 `complete` 提示词时宿主恢复该段为唯一段落，提示词替换不生效；规则与描述为静态英文文本，宿主改动 job 工具名或后台任务机制时需同步更新。
- pwsh 替换仅在 Windows 上且会话处于 `danger-full-access` 模式（或未启用 `sandboxPolicy`）时生效；Git Bash（MSYS2）不兼容 Windows 低完整性 `windows-acl` 受限令牌（会产生 `couldn't create signal pipe, Win32 error 5`），因此 `read-only` 与 `workspace-write` 会话保留宿主 `pwsh`。
- pwsh 替换依赖用户本机已安装 Git for Windows（或配置 `bashPath` / `DSH_GIT_BASH_PATH`）；探测在行启用且该选项开启时执行一次，安装或修复 Git Bash 后需重启或重载本行生效。
- pwsh 替换依赖宿主运行中安装里的 `@deepseek-ai/dsh-bash-local` 与 `@deepseek-ai/dsh-tool-bash`、`agent/created` 串行 await、`session/event` 的 `sandbox/mode`、`tools.restrict` 与作用域工具语义；退出码说明去重依赖段名 `tool:bash`、`tool:pwsh` 与装配上下文的 `agent`；报错提示通过 `@deepseek-ai/dsh-shell` 的 `parseExitStatus` 定位尾部状态标记；每次调用默认传入 `MSYS_NO_PATHCONV=1` 关闭 MSYS 自动路径转换，向 Windows 原生程序传路径时需提供相对路径或原生 Windows 路径，需临时开启自动转换时由命令自行覆盖 `MSYS_NO_PATHCONV=0`。

## 性能优化

- 关闭左右侧边栏过渡与渐显动画依赖宿主 `AppFrame`（`[data-animating]`、`[data-rightbar-col]`、`[data-side]`、`[data-sidebar-drawer]`、`[data-sidebar-mask]`）、`SidebarRoot` 与 `WorkspaceBrowser`（`[data-sidebar-toggle]`、`[data-sidebar-animating]` 与 CSS Module 语义类名片段 `wide`、`fading`、`railIn`）以及 `SidebarRight`（`[data-sidebar-right-panel]`、`[data-dockkit-host="dock"]`、`[data-dockkit-empty]`、`[data-dockkit-divider]`）约定；宿主改版调整这些属性或类名结构时对应规则失效并恢复默认动画。
- 终端标签页保持挂载依赖宿主 `terminal` 标签页 kind、`sidebarRightTabs.get`/`subscribe` 接口与未冻结的可扩展定义对象；宿主改名、冻结定义或调整保留机制时跳过写入并输出警告，终端恢复宿主默认行为。
- 直接修改定义属性不会触发宿主注册表通知，切换标签页或会话时才按新值保留或卸载正文。
- 每个访问过的终端在关闭前保留 xterm 实例与输出流，占用内存并继续接收输出；停用「性能优化」行可恢复宿主默认重连行为。

## 快捷继续会话

- 输入框包装依赖宿主 `conversation.composer.bar` 单条目槽位、内置条目 `module` 为 `@deepseek-ai/dsh-client-ui-conversation`，以及宿主输入框的 `useProjection('conversationContinuation')` 与 `retry` 注入契约；宿主改包名、拆分输入框或改变继续投影形状时包装跳过并恢复原生输入框。
- 继续状态判定依赖宿主事件窗口的 `user/message`、`assistant/message`、`assistant/attempt` 与 `message.content` 块结构；宿主调整事件结构时可能误判最后输出类型。
- 文本继续依赖宿主公开 `SessionFace.beginSubmission` 与携带 `requestId` 的 `prompt` 让聊天视图按本人输入滚动；接口缺失时退回直接 `prompt` 并仍由本包滚动容器定位回到底部。
- 自动回到底部依赖当前会话输入框卡片 `data-composer-session` 与祖先 `[data-conversation-scroll]` 属性；宿主调整属性名或移除滚动容器时跳过滚动，继续动作本身不受影响。
- 宿主公开 `session.prompt` 只接受可继续报错会话的空请求；其它非 text 状态由本包宿主路由调用 `sessionController.resolveAgent`、`Agent.runMaintenance` 与 `Agent.followup` 提交空 `retry` 用户消息。宿主调整这些接口或空 retry 消息投影时，继续失败并记录前端告警，不发送文本消息。
- 继续按钮仅在宿主输入框自身允许继续的空闲条件下显示，运行中、草稿、附件、队列、阻止、无权限与子代理会话保持原生行为。

## 经典 Markdown 样式

- 样式覆写依赖宿主 `MarkdownText` 根容器类名以 `_markdown` 结尾（`div[class*="_markdown"]:where([class$="_markdown"], [class*="_markdown "])`）、紧凑变体携带 `data-markdown-variant="compact"`、文件链接/引用携带 `_fileLink`/`_fileMention` 类名片段、轨迹页紧凑上下文选择器特异性高于基础 `MarkdownText` 选择器，以及明暗主题 `body[data-ds-dark-theme]` 与 `--dsw-*` / `--dsh-content-font-delta` 令牌；宿主重构 `MarkdownText` DOM 结构、调整轨迹页选择器特异性或移除上述令牌时部分规则会失效或覆盖宿主紧凑排版。

## 更宽的右栏

- 覆盖样式依赖宿主 `AppFrame` 的 `[data-rightbar-col]`、`[data-rightbar-fullscreen]`、`[data-sidebar-drawer]`、`[data-side="rightbar"]` 与 `[data-side="sidebar"]` 属性，`SidebarRight` 的 `[data-sidebar-right-panel]` 与行内 `--dsh-sidebar-right-panel-width` 变量，以及中间列紧邻 `[data-rightbar-col]` 之前、左侧栏列紧邻中间列之前的结构；宿主调整列顺序、属性名或面板宽度变量时覆盖样式失效并恢复宿主挤压表现。
- 拖拽接管依赖宿主右侧栏手柄为 frame 直接子元素并在捕获阶段以 `stopPropagation` 屏蔽宿主 React 处理器，同时依赖右侧栏列为 `pointer-events: none` 时 dockkit 宿主显式声明 `pointer-events: auto`；宿主改为自定义手柄元素、调整事件绑定层级或移除该声明时交互可能失效或被透明列拦截。
- 宿主在可用宽度不足时按既有规则自动收起右侧栏：当框架宽度减左侧栏宽度与 400px 对话区下限后不足 300px 时，宿主以 `canShow: false` 收起面板，插件无法从外部改写该判定，此时需先加宽窗口或收起左侧栏。
- 宽度偏好保存在本包自己的 `localStorage` 键，与宿主 `dsh.layout.widths` 分开；首次启用只读取宿主键的 `rightbar` 作为初值，关闭开关后宿主恢复自己的保存宽度。

## 右侧文件栏增强

- 隐藏项默认开启通过 `ctx.slots.entries('sidebar.right.pane.tab')` 读取宿主 `ui-sidebar-files` 注册项并调用 `setSearchPreferences` 直接同步；宿主调整内部注册项结构时静默跳过，不做 DOM 兜底同步。
- 文本直接编辑通过 `sidebar.right.tab.document` 槽位以 `priority: -2` 覆盖宿主的 `code` 正文键，并借助 `[data-document-viewer-menu]` 与 `[role="menu"]` 收敛为二态；观察器收敛于 `[data-rightbar-col]`、其父容器浅层及 `document.body` 直接子节点浅层，宿主调整正文键名或更高优先级时需同步核对。
- 单文件编辑上限固定为 `4 MiB`，二进制文件与非普通文件拒绝编辑；外部同时修改同一文件时返回 `409` 冲突由用户选择重新加载或覆盖保存。
- 字号持久化依赖宿主 `configEditor.edit()` 写入当前 profile；无 `configEditor` 的只读运行环境仅支持查看当前配置。
- 悬停 `@` 引用通过纯 CSS 伪元素挂载于宿主文件树行主操作元素末尾（`li[data-files-entry][data-files-path] > div:not([data-dsh-sft-inline-host]):hover > button|span:first-child::after`），不向文件树注入按钮 DOM 也不注册 `MutationObserver`；悬停变绿与点击拦截基于名称末尾元素几何坐标计算，依赖宿主文件树 `data-files-entry`、`data-files-path`、主操作元素内部末子节点为名称容器、`[data-sidebar-right-session]` 与 `--dsw-*` 主题令牌。
- 悬停 `@` 伪元素仅在支持鼠标悬停时显示，无原生 tooltip 与悬停禁用态，点击时按输入框状态提示结果；引用芯片的提及拼写直接调用 `@deepseek-ai/dsh-file-reference/grammar` 的 `formatFileMention`，文件夹带闭合引号与结尾斜杠。
- 选中文本引用与点击跳转依赖宿主 `inputTriggers.registerSource`、`uiConversation.userText.register`、`conversation.user.text.node` 槽位、`sidebarRight.openResource` 及 `[data-document-markdown]` 结构；文件存在未保存修改时不弹出浮窗；Markdown 渲染态通过源码匹配反查 1-based 行列，在复杂嵌套语法或大段重复文本处可能存在定位偏差，点击跳转严格按原行列号定位并在越界时钳制到有效范围。
- 目录路径链接重定向依赖宿主 `sidebarRight.openResource` 与 `openResourceIn` 实例方法可写、`/ops/resolve` 返回文件系统类型、`@deepseek-ai/dsh-util-workspace-path` 的 `parseFileAddress` 地址语法、宿主原生 `files` Tab 类型与 `dsh-sft-dir-browser` Tab 的 `params.dir` 导航参数；宿主将方法设为不可写、改变地址语法或远程执行主机的目录链接会跳过改写并保持宿主原文件资源打开流程。
- Markdown 渲染态行号定位高亮依赖宿主 `sidebar.right.tab.document.action` 槽位（`MARKDOWN_BODY_ID`）、`[data-document-markdown]`、`[data-document-frontmatter]` 与 `[data-textpreview-body]` 结构以及 `MarkdownText` 块级 DOM 顺序；宿主改动该槽位契约、滚动容器属性或 Markdown 块渲染结构时，复杂嵌套语法可能出现定位偏差或回退为无高亮。
- 侧边栏 Markdown 本地链接可点击依赖宿主 `MarkdownDelegateProvider.openFile` 协议、`sidebar.right.tab.document` 槽位（`MARKDOWN_BODY_ID`）、`documentMarkdown` 字典命名空间、`useResource` 的 `absolutePath`、`sidebarRight.openResource` 的 `params.line` 与 `[data-document-markdown]` 结构；宿主改版上述契约、槽位优先级或链接协议时链接可能退回纯文本或无法定位行号。
- 文件树右键操作、行内编辑、上方路径栏编辑与目录浏览依赖宿主 `ctx.contextMenus`（要求同步调用 `resolve`）、`sidebar.files.tree` 工厂（含 `highlight` 与 `omitted`）、`[data-files-page]`、`[data-files-entry]`、`[data-files-path]`、`[data-textpreview-path]`、`[data-files-body]`、`[data-files-reload]`、`[data-files-search-toggle]` 与 `[data-files-search]` 约定，并通过文档捕获阶段 `contextmenu`/`keydown` 限定菜单仅作用于右侧文件树；宿主调整这些扩展点、属性或异步派发菜单时需同步核对。
- 目录浏览 Tab 顶栏的外部应用打开按钮消费宿主 `@deepseek-ai/dsh-host-open-in-app/shared` 导出的 `OPEN_IN_APP_*_ROUTE` 路由常量，并与原生共享 `localStorage['dsh.open-in-app.choice']`；宿主移除路由或无本机可用应用时自动隐藏按钮。
- 原生文件 Tab 与插件文件夹 Tab 的 `Ctrl+F`（macOS `Cmd+F`）通过捕获阶段 `keydown` 驱动 `[data-files-search-toggle]` 与 `input[data-files-search]`，依赖 `[data-files-page]`、`[data-sidebar-right-panel]`、`.cm-editor`、`[data-code-preview]` 与 `.xterm` 作用域标识隔离其他区域。
- 子文件夹在新 Tab 打开依赖目录行主操作按钮结构、`[data-sidebar-right-session]`、`sidebarRight.tabDomain.occurrence().navigation` 的目录参数、`sidebarRight.tabDomain` 与 `sidebarRight.focus`，并通过捕获阶段 `contextmenu`/`keydown` 区分目录行与路径标签；宿主调整行结构、导航记录或菜单触发方式时需同步核对。
- 编辑态注释快捷键接管依赖宿主 `ctx.shortcuts` 服务的 `shortcuts.open` 命令对象、内部 `registry.commands` 映射与 `catalog` 有效绑定结构；宿主调整命令 id、命令对象可写性或注册表结构时自动降级为宿主默认快捷键分发，桌面端编辑器内可能重新弹出「快捷键」速查，需同步核对。
- `/ops/*` 路由与本机文本编辑器允许读写与浏览宿主进程可读写的本机路径，通过 `WorkspaceFileScope.roots` 提取 `host.kind === 'local'` 绑定并严格保护本地会话工作区根目录不被重命名或删除；远程 `exec-host` 文件树右键不挂载本地文件操作菜单，且纯远程会话下 `sidebar-file-tools` 不会把远程工作区路径当作本机工作区根目录。
- 本机系统剪贴板读取通过零依赖系统命令实现（Windows 使用 `powershell.exe`，macOS 使用 `osascript`，Linux 使用 `wl-paste`/`xclip`），依赖宿主与客户端位于同一本机；纯远程浏览器访问降级读取浏览器 `paste` 事件中的文件且单批上传上限为 `32 MiB`。
- Shell 卡片粘贴后清除选中高亮依赖 `@xterm/xterm` 对空 `paste` 事件与括号粘贴模式的处理（启用模式时发送空括号帧，关闭时触发空 `onData` 且被宿主终端模型忽略）以及用 `ClipboardEvent.isTrusted` 区分原生与合成粘贴；宿主升级调整这些契约后可能重新出现粘贴高亮或产生额外输入，需重新执行隔离真机验证。
- Shell 卡片连按撤销/重做通过 `TerminalUndoDispatcher` 基于预期命令快照顺序发送差分步骤，依赖 shell 按输入顺序处理 PTY 输入与控制序列；前台程序改变输入处理顺序或忽略控制序列时连续撤销结果可能偏离预期，需重新执行隔离真机验证。
- Shell 卡片选区删除、多行上下换行、提示符退格保护与 `Ctrl+Z` 撤销重做依赖 `@xterm/xterm` `DomRenderer` 的 `.xterm-rows`、`.xterm-cursor`、`.xterm-selection` 与 `.xterm-viewport` DOM 结构及常见提示符前缀格式；宿主切换为 Canvas/WebGL 渲染器或使用非标准提示符格式时对应输入增强将安全回退为终端原生行为，且 Git Bash 在用户手动强制配置非 UTF-8 区域设置时删除多字节非 ASCII 字符仍依赖提示符起点边界阻断保护 `$ ` 不被擦除。
- Windows 终端 UTF-8 自动注入通过包装宿主 `ctx.subprocess.spawnTerminal` 实现：宿主将 `spawnTerminal` 设为不可写或调整 `SubprocessTerminalSpawnSpec.env` 字段时桥接静默跳过；若用户已在 `~/.bashrc`、`~/.bash_profile`、系统环境变量或终端配置中显式设定非 UTF-8 `LANG`/`LC_ALL`/`LC_CTYPE`，启动后的壳初始化脚本或已有区域配置优先于插件默认值。

## 本包共享宿主实例清单

- 本包运行时依赖宿主提供的 `cordis`、`schemastery`、`dsh-app-boot`、`dsh-home-paths`、`dsh-llm`、`dsh-session`、`dsh-session-store`、`dsh-shell`、`dsh-skill`、`dsh-tools` 与 `dsh-working-directory`；被打进 bundle 时会产生第二份实例，`appendPluginRecord` 的品牌检查随之失败。
- 打包外部化与内联配置见 [how-it-works.md](./how-it-works.md#本包构建依赖与本地加载)。

## 删除会话

- 清理会先归档未置顶会话并永久删除已归档会话日志目录，无法撤销。
- 打开中的会话（`keepIds`）、运行中的会话（`WorkspaceActiveSessionError`）会被跳过；请求开始时或删除阶段仍由 `ctx.sessions` 持有的会话会计入 `deferred` 并保留日志，重启 DSH 释放内存后可删。
- 日志目录删除面向默认 JSONL 目录布局（`<DSH home>/sessions/<project key>/<session id>`），通过单次目录索引批量删除，不逐个调用宿主 `workspaceRegistry.deleteSession`：宿主当前仅提供单会话串行删除接口，每次调用都会全量扫描磁盘会话头并多次重写状态文件，批量清理场景下耗时显著偏高。
- 打开状态只覆盖当前客户端：同一会话在另一个浏览器窗口或客户端打开时仍会被清理。
- 读不到界面持有信息时按无打开会话继续清理，打开中的会话可能被归档。
- 已归档集合中仍有条目但日志已消失的会话不再出现在计数里。

## 重启

- 桌面重启依赖 Windows 的 `explorer.exe` 与 Windows Script Host；两者不可用时返回失败原因与日志路径。
- 网页场景在受理后退出当前进程；端口被其他进程占用时新进程可能启动失败，日志在 `~/.dsh/logs`。
- 页面在重启期间需要持续轮询，浏览器休眠会推迟刷新。

## 本包前端分包与服务回退

- 宿主浏览器模块表通过 `provides` 暴露的第三方模块为 `@deepseek-ai/dsh-client-ui-react` 提供的 React 族与 TanStack Virtual；宿主代码查看器的 CodeMirror 与文档预览的 `yaml` 属于私有分包，本包编辑器与 frontmatter 解析内联自带依赖。
- 前端服务可选：`slots`、`locale`、`workspaces` 缺失时对应功能静默跳过。
- 状态路由请求失败时保留当前界面，行停用后最多延迟一个轮询周期才消失。

## 技能监听

- 技能目录不存在时按 5 秒间隔探测，目录创建前不会报错。
- 同时监听的项目数上限为 64，超出后淘汰最久未使用的项目。
- 单个技能文件超过 256KB 时跳过。
