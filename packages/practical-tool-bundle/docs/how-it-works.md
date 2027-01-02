# 工作机制

## 包结构

一个 npm 包承载多个宿主行、一个预设声明与两个预设子行。宿主按 `cordis.patch.yml` 的 `name` 分别 import 各入口。

| 入口 | 行 id | 作用 |
| --- | --- | --- |
| `dist/index.mjs` | `dsh-plugin-practical-tool-bundle` | 根行：聚合状态路由，并拥有浏览器半部 |
| `dist/lite-preset.mjs` | `preset-lite` | 简洁模式预设注册 |
| `dist/agent-optimization.mjs` | `agent-optimization` | Agent 优化：精简工具 Schema、允许 Shell 并行、后台任务等待规范、pwsh 替换、`change_workdir` 与更好的 grep & glob 六个可配置能力 |
| `dist/experience-optimization.mjs` | `experience-optimization` | 体验优化：右栏能力增强、更宽的右栏、Shell 保持连接、禁止过渡动画、加载项目 Claude 技能、推理报错自动重试、非正常结束 Turn 允许 Fork、经典 Markdown 样式与快捷继续会话九个可配置能力 |
| `dist/widgets.mjs` | `widgets` | 小工具：重启按钮与清理会话按钮两个可配置能力 |
| `dist/official-features.mjs` | `official-features` | 官方插件配置：上下文压缩引擎挂载与配置、官方宿主功能开关 |
| `dist/codex-behavior.mjs` | `codex-behavior`（预设子行） | 简洁模式的完整静态系统提示词与预设作用域工具描述覆写 |
| `dist/lite-send-message.mjs` | `lite-send-message`（预设子行） | 简洁模式的 `send_message` 工具与身份上下文 |
| `dist/client.js` | 随根行 | 浏览器入口：字典注册、状态轮询与按需分包调度 |
| `dist/client.*.js` | 随根行 | 30 个浏览器按需分包：各功能与配置面板、文件栏工具、编辑内核与 10 种语言包 |

`assets/launcher.cjs` 由重启行以 detached 进程启动，通过 `new URL('../assets/launcher.cjs', import.meta.url)` 定位，因此必须随包发布。

## 简洁模式预设

`preset-lite` 声明位于 `cordis.patch.yml` 的 insert 列表，`id` 为 `lite`，`order` 为 2。该行由本包模块 `dsh-plugin-practical-tool-bundle/lite-preset` 直接注册，官方 `standard.patch.yml` 保持原样。

- `plugins` 为 15 项基础模块清单：persona（前缀为空串）、项目指令、时间、按当前平台启用的 `tool-bash`/`tool-pwsh`、文件（`applyPatch: false`、`readLimit: 1000`）、搜索（`sampleOverCapGlobResults: false`）、后台任务、技能（`customSkillDirs` 指向宿主 `@deepseek-ai/dsh-agent-preset` 自带 `skills` 目录）、工具技能、`tool-subagent`、`lite-send-message`、网络（`fetch: true`、`searchTimeoutMs: 60000`）、压缩组与 `codex-behavior`。
- 行配置由 `@deepseek-ai/schemastery` 的 `Config` schema 定义 `subagent` 与 `web` 两个默认开启的 `.volatile()` 布尔开关：关闭 `subagent` 时裁剪 `tool-subagent` 与 `lite-send-message`，关闭 `web` 时裁剪 `tool-web`，同时向 `codex-behavior` 子行透传 `{ subagent, web }`。
- 注册模块在 `apply` 上设置 `Symbol.for('cordis.group')`，让 Loader 保留 `plugins` 中的 `!!js` 节点交由预设注册表求值；收到 `loader/volatile-update` 且选项有变化时通过串行队列先注销再重新注册，后续新建会话立即生效。
- Plugins 页行配置面板由 `client.lite-preset.js` 分包注册到 `plugins.row.config`（槽位键 `dsh-plugin-practical-tool-bundle#preset-lite`），复用 DSH 原生 `Switch` 与 `Button` 展示两个开关并通过 `form.mutate` 差异保存。
- Windows 上的 `pwsh` 由 `agent-optimization` 行的 `bashInsteadOfPwsh` 选项统一替换为 `bash`，简洁模式自带声明与标准模式一致。
- `codex-behavior` 在 `preset-lite` 预设作用域内注册唯一 `complete: true`、`interpolate: false` 的静态系统提示词段 `lite:complete-prompt`（段序 `0`），取代宿主 `persona` 与各工具模块分散的静态段，同时由宿主完整保留动态 `contexts`；正文仅提及已启用的简洁模式自带工具、统一以 `shell` 指代 shell 工具、按 Windows 与 Linux/macOS 区分进程退出细则及文件引用路径规则，`## Using your tools` 按开关条件包含 `web` 与 `subagent` 条目并将 `subagent`/`send_message` 指引置于段末，后接后台任务等待规范、五段通用行为约束及末尾独立的 `## Resource references` 段落（以三段式 `MUST` 强约束与平台专属正向示例统一规定 Markdown `[label](destination)` 资源引用总纲、本地文件绝对路径与 GitHub 行号片段及含完整 `http://` / `https://` 协议的外部 URL 链接格式）。
- `codex-behavior` 同时在 `preset-lite` 预设作用域调用 `ctx.tools.setRoot()` 挂载 `LiteToolDescriptionRegistry`，按固定 7 工具映射表仅覆写 `bash`、`pwsh`、`read`、`edit`、`write`、`glob` 与 `grep` 的顶层 `description`（其余官方与全局工具原样透传），通过 `WeakMap` 缓存实时 getter/setter 包装对象与 `agent-optimization` 参数裁剪、原地补丁及宿主 `exec-host-policy` 协同，且严格隔离在简洁模式内。
- `bash` 与 `pwsh` 描述的工具路由表按各自的命令名生成。
- `lite-send-message` 注册 `send_message` 工具与 `lite-send-message:identity` 身份上下文；根代理与子代理按名称互相回话。
- 预设贡献 15 个工具名；会话工具目录另含宿主全局行提供的工具。
- 热替换出现重复 id 时保留旧注册并记录 warning。

## Agent优化行

`agent-optimization` 在单个宿主功能行中提供精简工具 Schema、允许 Shell 并行、后台任务等待规范、pwsh 替换为 bash、`change_workdir` 工作区切换与「更好的 grep & glob」六个可配置能力，依赖 `tools`、`agents` 与 `systemPrompt`。

- 行配置由 `@deepseek-ai/schemastery` 的 `Config` schema 定义：`slimToolSchema`、`parallelShell`、`jobBackgroundWait`、`bashInsteadOfPwsh`、`changeWorkdir`、`betterSearch` 六个布尔选项默认开启，`bashPath` 为可选 Git Bash 路径；字段均标记 `volatile` 供宿主配置表单投影。`resolveAgentOptimizationConfig` 读取并解包宿主 `Volatile` 引用，对缺省或非法开关回落开启并忽略空白路径。
- Plugins 页行配置面板由 `client.agent-optimization.js` 分包注册到 `plugins.row.config`，使用宿主 `props.form` 与 DSH 原生 `Switch`、`Input`、`Button` 呈现六个开关（`parallelShell` 位于第 3 行 `jobBackgroundWait` 之后）与路径输入，保存时通过 `form.mutate` 按差异写入 profile。
- 本行将能力挂载为子插件并监听 `loader/volatile-update`：`slimToolSchema` 与 `parallelShell` 共用单一工具影子子插件，单开关变化时经 `notifyShellToolsChanged` 原地同步（仅切 `parallelShell` 时保持 `edit`/`write` 影子引用不变），两者同时关闭时释放该子插件；其余选项各自独立热切换，关闭时释放对应监听、影子、工具限制、补丁与子插件，`bashPath` 变化时重建 Git Bash 子插件。行停用时释放全部子插件与根级监听。
- 根行在自身上下文绑定宿主 `tools/change` 监听，各能力子插件共享该监听；配置热切换只重建能力订阅，宿主监听保持到整行卸载。
- 完全权限会话切换时先同步隐藏 `pwsh`，再异步挂载本机 Git Bash 与 `bash` 工具；切回工作区内修改或只读模式时解除隐藏并卸载 bash，避免同一轮请求同时列出两个 shell 工具。
- 根行提供认证探针路由：`GET /api/dsh-practical-tools/agent-optimization/probe` 返回协调事件、屏蔽、批次、监听调用、每能力同步耗时、错误数以及各能力的影子与挂载计数；`POST` 仅在 `DSH_PRACTICAL_TOOLS_PROBE=1` 时接受 `reset` 与 `stress`，`stress` 通过活跃 Agent 作用域 `tools.register()` 与释放真实写入工具并在响应前清理临时工具。探针只保存计数、耗时、时间戳与能力名。

### 精简工具 Schema 与允许 Shell 并行

- 启动时遍历 `ctx.agents.list()` 并监听 `agent/created`、`agent/disposed` 与共享协调器的 `tools/change` 刷新。
- 通过 `agentPresets.inspectCompositions(agent.ctx)` 识别使用非 native 执行器/根注册表（如 `@deepseek-ai/dsh-tool-registry-ptc` 或 `@deepseek-ai/dsh-tool-executor-ptc`）的会话：`slimToolSchema` 跳过这些会话，`parallelShell` 对全部会话生效（包含原生预设、简洁模式、PTC 与子代理）。
- 在 `agent.ctx` 作用域内通过 `tools.register()` 注册影子定义，覆盖外层/预设层的同名定义；当会话自有层已存在同名 shell 工具（如 `bashInsteadOfPwsh` 挂载的 `bash`）时，通过 `src/slim-tool-schema/in-place.ts` 的共享 `WeakMap` 可逆原地补丁覆盖并在停用或关闭开关时精确恢复（原本无 `isConcurrencySafe` 的对象还原时删除该属性）。
- `slimToolSchema` 开启且处于原生会话时：`edit` 与 `write` 浅克隆并移除 `parameters` 中的 `sandbox_permissions` 与 `justification`；`bash` 与 `pwsh` 同时移除 `description` 与 `workdir` 参数、顶层描述中的 `Provide \`description\` before \`command\` in the arguments.` 引导句以及引导传入 `workdir` 的语句，并在 `execute`/`presentCall` 入口剥离残留 `workdir` 与无效 `description` 入参，在 `presentResult` 入口剥离无效 `description` 入参。
- `parallelShell` 开启时：为所有可见 `bash` 与 `pwsh` 的会话设置常量分类函数 `PARALLEL_SHELL_CONCURRENCY_SAFE`（返回 `true`），使同一步内多个 shell 调用进入宿主并发池执行；简洁模式工具根包装（`src/codex-behavior/tool-root.ts`）始终实时透传 `isConcurrencySafe`。
- 同步时优先经 `src/tool-shadow-reuse.ts` 调用 `host.tools.getRegistration()` 读取底层原始定义，将 `isConcurrencySafe` 纳入源快照，并在源对象、核心字段与工具级组合选项键未变化时复用既有影子对象引用，保持宿主 `ToolStep` 严格引用校验稳定。

### 后台任务等待规范

- 在 `system-prompt/assemble` 瀑布上注册监听：`next()` 之后把 `tool:jobs` 段的文本换成等待规则，段名、位置与段数不变。
- 注入条件是装配上下文的 `toolStep.declarations` 命中 `job_output`、`job_list`、`job_kill` 之一；PTC 根只声明 `run_code` 时，按装配结果 `tools:sdk` 段里的顶层工具声明识别 job 绑定；缺少 `toolStep` 的旁路装配保持原文。
- 启动时遍历 `ctx.agents.list()` 并监听 `agent/created`、`agent/disposed` 与共享协调器的 `tools/change` 刷新，经 `src/tool-shadow-reuse.ts` 优先通过 `host.tools.getRegistration('job_output', agent)`（缺失时依次回退 `tools.registered` 与 `tools.get`）读取底层 `job_output` 定义，在 `agent.ctx.tools.register()` 注册覆盖影子，并在底层源对象与核心字段未变化时复用原影子对象引用，同时生效于原生工具表与 PTC `tools:sdk` 绑定。
- 影子定义移除 `parameters` 中的 `wait` 与 `timeout_ms`、替换顶层 `description`，并在 `execute` 与 `presentCall` 调用前剥离越界传入的 `wait`/`timeout_ms`；其余 `output`、`finalizeContent` 等宿主成员原样保留。
- 监听注册在宿主层；`dsh-scope` 放行未打标签的监听者，因此每个会话的装配都会经过本能力，预设 id 不参与判定。
- 预设声明 `complete` 提示词时，宿主在瀑布之后把该段恢复为唯一段落，本能力的提示词修改随之丢弃。

### pwsh 替换为 bash

- 仅在 Windows 上工作，其他平台直接返回。
- 启用时按顺序探测用户本机 Git Bash：`config.bashPath` → `DSH_GIT_BASH_PATH` → Windows 注册表 `GitForWindows` → `PATH` 中 `git.exe` 推导 → 常见安装目录。优先选择 `bin\bash.exe`，排除 WSL 与 rubash shim，并用 `--version` 验证为真实 MSYS2 GNU Bash；不可用时输出 warning 并保留 `pwsh`。
- 仅对处于 `danger-full-access` 模式（或未挂载 `sandboxPolicy`）的会话生效；`read-only` 与 `workspace-write` 会话保留宿主 `pwsh`。
- 对符合条件的会话在 `agent.ctx` 作用域内挂载隔离的 `shell` 领域：基于运行时解析的宿主 `@deepseek-ai/dsh-bash-local`（`LocalBashExecutor`）构造 `GitBashExecutor`（以 `[bashPath, '-c', command]` 委托 `executeArgv`，`sandboxMode = undefined`），并在 Windows 上通过 `resolveGitBashExecEnv` 补充 `LANG=C.UTF-8` 且默认注入 `MSYS_NO_PATHCONV=1`（按大小写无关保留 `spec.env` 与 `spec.dshEnv` 中的显式设置与墓碑），配合宿主 `@deepseek-ai/dsh-tool-bash`。
- 挂载后原地装饰该会话的 `bash` 定义：顶层描述改写为 Windows Git Bash（MSYS2）说明，写明无法通过独立 argv 传参、默认启用 `MSYS_NO_PATHCONV=1` 关闭 MSYS 自动路径转换后的 `/` 参数透传与 Windows 原生程序路径要求；前景非零退出码、信号终止、超时与非中止基础设施报错附带一句英文 Git Bash 排查提示，插入在末尾 `[exit code: N]` / `[killed by signal: X]` 标记之前以兼容宿主 `parseExitStatus`。
- 用 `tools.restrict({ deny: ['pwsh'] })` 隐藏继承自预设的 `pwsh`；会话自身已注册的私有同名工具不受影响。
- 在 `system-prompt/assemble` 瀑布上按 `context.agent` 匹配生效替换状态：命中时把 `tool:bash` 段文本置空，撤回与宿主 `tool:pwsh` 段重复的退出码说明；`tool:pwsh` 段与其他内容保持原样。会话切回受限模式、销毁或停用本行后不再处理。
- 生效与同步时点：`agent/created` 串行 await 完成初始替换；启用时清扫已有会话；监听全局 `session/event` 的 `sandbox/mode` 事件实时挂载或释放；`tools/change` 经共享协调器刷新补挂与补装饰。
- 任一步失败只记录 warning，`pwsh` 保持可用，不阻断会话创建；会话释放或能力停用时解除隐藏并卸载子插件，`pwsh` 立即恢复。

### 工作区目录切换工具

- 在宿主 `ctx.tools.register()` 注册 `change_workdir`，除显式收紧工具白名单的 `chat` 预设外，对 `standard`、`ptc`、`lite`、`minimal` 与自定义预设均可用。
- 目标目录须为会话初始工作区根目录（`agent.session.header.cwd ?? workingDirectory.defaultDirectory`）或其子目录：省略、`undefined`、空串与空白串复位至工作区根目录；其余输入先尝试解析为绝对路径（Windows 盘符、UNC、MSYS `/c/...` 与 POSIX 绝对路径），再尝试基于当前 `workingDirectory`（`workingDirectory.get(session)`）解析为相对路径（正/反斜杠、`.`、`..`），经规范真实路径校验拦截越界、外指符号链接与非目录目标，再由 `workingDirectory.set()` 提交。解析目标与调用前当前目录一致时返回 `"You are still in <cwd>. The workspace root is <workspace>."`；切至其他子目录返回 `"Working directory changed"`，回到工作区根目录返回 `"Working directory reset to workspace root"`（失败提示 `"The workspace root is <workspaceRoot>. New working directory must ..."`）。
- `bash` 与 `pwsh` 的 `workdir` 参数裁剪归属「精简工具 Schema」，本能力只负责 `change_workdir` 工具的注册、注销与工作区目录切换。

### 更好的 grep & glob

Agent 优化中的「更好的 grep & glob」能力（配置项 `betterSearch`）在全部会话的作用域内覆盖宿主 `glob` 与 `grep`，包含 PTC 会话。升级核对与移除条件见 [known-risks.md](./known-risks.md#宿主-glob-与-grep-核对)。

- 搜索根目录与显式 `path` 放宽：
  - 宿主在会话工作目录启动 ripgrep，`pattern` 与 `include` 因此相对会话工作目录匹配。
  - 本能力把 `path` 作为 ripgrep 的工作目录，`pattern` 与 `include` 相对 `path` 匹配。
  - `grep` 的 `path` 为文件时，工作目录取其所在目录。
  - 祖先忽略规则解除（`src/better-search/ignore.ts`）：当 `grep` 显式传入指向目录的 `path`，且目标目录被祖先 `.gitignore`、`.ignore`、`.rgignore` 或 `.git/info/exclude` 排除（或经由符号链接跨越所属 Git 仓库边界）时，自动向 ripgrep 传入 `--no-ignore-parent` 屏蔽外层祖先忽略文件，同时保留目标目录自身内部的忽略文件；缺省 `path` 与常规受追踪目录维持原有忽略行为。
  - 符号链接子目录发现（`src/better-search/symlinks.ts`）：当 `glob` 或 `grep` 显式传入指向目录的 `path` 时，通过三级优先有界 BFS（非隐藏真实目录 → 已发现软链目标内部 → 隐藏真实目录）发现有效符号链接/联接点子目录，剔除悬空软链、循环软链、软链文件与同可见度内部互链后，按 16 KiB 命令行字节预算分批作为显式位置参数传给 ripgrep 并合并去重；`grep` 同步遵守当前生效的忽略规则与隐藏目录过滤；缺省 `path` 保持默认不展开符号链接子目录。
- 复用宿主实现：`src/host-modules.ts` 从运行中的 DSH 安装加载 `@deepseek-ai/dsh-tool-fs-search`，沿用其参数构建、进程启动与结果解析函数。模块缺失或导出不符时记录告警并保留宿主工具。
- 参数处理：
  - 去掉开头的 `./`，Windows 上把作为分隔符的反斜杠换成 `/`。
  - 盘符绝对路径、UNC 路径与 `..` 直接报错，提示把目录移入 `path`。
  - `path` 不存在，或 `glob` 的 `path` 为文件时直接报错。
- 输出：
  - 结果路径还原为相对会话工作目录的形式，工作区外的结果使用绝对路径。
  - 空结果写明搜索条件、搜索范围与被跳过的内容。
  - 影子定义的 `origin` 指向宿主定义，宿主据此保存超量结果。
- 简洁模式的顶层描述由 `codex-behavior` 提供，参数说明与输出由本能力提供。
- 在 Agent 优化配置面板的「更好的 grep & glob」开关启停，关闭或行停用时恢复宿主工具。

### 工具变更协调

- 精简工具 Schema、后台任务等待规范、pwsh 替换等能力经 `src/tool-change-coordinator.ts` 共享按宿主 `agents` 服务隔离的协调状态：同一轮同步代码中的多次外部 `tools/change` 合批为微任务刷新，每项能力每批最多全量同步一次。
- 精简工具 Schema 通过 `registerShellShadowHandler` 登记唯一的 shell 影子处理器，`bashInsteadOfPwsh` 经 `notifyShellToolsChanged` 与 `releaseScopedShellShadow` 触发会话同步与单项释放，避免同作用域重名注册冲突与进行中 `ToolStep` 引用失效。
- 影子释放、注册、底层读取与 `tools.restrict` 写入包裹在屏蔽区间内；写入期间宿主同步发出的 `tools/change` 被共享订阅的能力共同忽略，跨能力事件回环为 0。
- 宿主其他 `tools/change` 监听者保持原有同步通知语义；`agent/created`、`agent/disposed` 与沙箱模式切换保持原有立即生效流程。
- 每个能力保留自身 `syncing` 防重入守卫，订阅释放时移除对应监听与回调；待执行微任务在行卸载后不再调用已释放的能力。
- 本行通过状态路由 `agentOptimization` 判断可用性并装卸 `client.agent-optimization.js` 配置面板分包，无其他前端界面。

- 同一宿主的 `tools/change` 监听由一个登记方的上下文承载。承载方卸载时，监听移交给其余登记方，各行可独立启停。

## 行与路由

全部路由在 `/api/dsh-practical-tools/` 下，位于宿主的 `/api` 认证围栏内。

| 路由 | 行 | 说明 |
| --- | --- | --- |
| `GET /status` | 根行 | 各功能行是否可用 |
| `GET /agent-optimization/probe` | 根行 | 读取Agent优化运行时探针快照 |
| `POST /agent-optimization/probe` | 根行 | 环境变量开启时重置计数或执行真实工具写入压力动作 |
| `POST /sweep` | `widgets` | 归档未置顶会话并删除已归档日志 |
| `GET /restart/info` | `widgets` | 当前进程标识与运行形态 |
| `POST /restart` | `widgets` | 重启服务或应用 |
| `GET /official-features` | `official-features` | 六项官方宿主功能的状态、受管行明细与 `disabledRows` 汇总 |
| `POST /official-features` | `official-features` | 写入 profile 停用或恢复一个官方宿主功能 |
| `GET /compaction-config` | `official-features` | 读取上下文压缩当前阈值与默认值 |
| `POST /compaction-config` | `official-features` | 通过宿主 `configEditor` 更新并热重载 `official-features` 行的压缩参数 |
| `GET /sidebar-file-tools/file` | `experience-optimization` | 读取任意宿主可读文本文件全量内容与版本标识 |
| `POST /sidebar-file-tools/file` | `experience-optimization` | 校验版本并原子写入手动保存后的文本内容 |
| `POST /sidebar-file-tools/ops/rename` | `experience-optimization` | 同目录重命名文件、文件夹或软链接，含工作区根保护与大小写重命名 |
| `POST /sidebar-file-tools/ops/create` | `experience-optimization` | 单级与 `/xx/xx` 多级路径原子新建文件或文件夹并补齐中间目录 |
| `POST /sidebar-file-tools/ops/delete` | `experience-optimization` | 永久删除文件、非空文件夹或软链接本身，保护工作区根目录 |
| `POST /sidebar-file-tools/ops/resolve` | `experience-optimization` | 解析相对路径、绝对路径与 Windows `/c/xx` 路径并识别文件或目录 |
| `GET /sidebar-file-tools/ops/list` | `experience-optimization` | 列出任意宿主可读目录（含工作区外目录）的直接子条目 |
| `POST /sidebar-file-tools/ops/search` | `experience-optimization` | 在任意宿主可读目录（含工作区外目录）内递归搜索文件名与相对路径，支持隐藏项、排除路径与 `.gitignore` |
| `GET /sidebar-file-tools/ops/clipboard` | `experience-optimization` | 读取宿主本机系统剪贴板中的文件与文件夹路径列表 |
| `POST /sidebar-file-tools/ops/paste` | `experience-optimization` | 复制文件与嵌套文件夹，自动生成不重名副本并拦截循环粘贴 |
| `POST /continue-session` | `experience-optimization` | 为空闲非 text 状态解析会话 Agent 并提交空 retry 继续用户消息 |

路由注册用 `ctx.inject(['connection'], ...)` 加 `ctx.effect`，行被停用时注册随 fiber 释放。启动器与代次判断另需 `webServer`。

## 状态路由与前端装卸

前端产物属于根行：根行停用即整份浏览器半部下线，也不会再发出状态请求。

- `GET /status` 每次请求读取 `ctx.get('loader')`，用 `loader.entries()` 按行 id 找到条目，判断 `disabled`、fiber 是否处于 ACTIVE 以及多功能行 `fiber.effectiveConfig` / `options.config` 中的子开关状态。
- 运行时条目 id 带组路径前缀，bundle 行是 `include:<行 id>`；查找先按完整 id，再按最后一段匹配。
- `FiberState` 在 cordis 中是 `const enum`，运行时没有值，代码按序号 2 比较。
- loader 不可用时全部状态字段回答 `null`；前端对 `null` 保持当前界面。
- 前端每 10 秒轮询一次，且只在页面可见时轮询；`visibilitychange`、`focus` 与配置面板保存成功后的 `dsh-practical-tools:refresh-status` 自定义事件会立即补一次。
- 浏览器端采用分级按需分包：首屏仅加载 `dist/client.js`；各界面块启用时通过宿主 `require.async('./client.<name>.js')` 拉取 `client.{sweeper,restart,perf-optimization,extend-turn-fork,classic-markdown,rightbar-overlay,continue-session,lite-preset,official-features,agent-optimization,experience-optimization,widgets,sidebar-file-tools}.js`，其中 `client.perf-optimization.js` 导出 `installDisableTransitions` 与 `installKeepTerminalMounted` 两个独立挂载器按各自开关控制 fiber，`client.extend-turn-fork.js` 包装 `conversation.chat.node` 槽位 `turn-tail` 条目组件解锁全部已渲染 Fork 按钮，`client.continue-session.js` 包装 `conversation.composer.bar` 槽位内置输入框条目，`client.classic-markdown.js` 注入限定于 `MarkdownText` 容器的经典排版样式表，`client.rightbar-overlay.js` 注入右侧栏覆盖样式并接管宽度拖拽；停用时取消在途挂载并经 `fiber.dispose()` 卸载，槽位注册、包装与样式随 fiber 回收，不需要刷新页面。
- 重型视图继续向下拆分：配置详情页按需拉取 `client.official-config.js`，目录浏览、草稿富预览与 Markdown frontmatter 字段按需拉取 `client.sft-dir-browser.js` / `client.sft-draft-preview.js` / `client.sft-md-frontmatter.js`，正文编辑器与 Diff 视图按需拉取 `client.editor.js` 与单例核心 `client.cm-core.js`；10 个 CodeMirror 语言包拆为独立 `client.lang-*.js` 分包，编辑器以纯文本先挂载立即可交互，再异步热注入语法高亮并在加载失败时保持纯文本可用。

## 官方插件配置

本行在 `plugins.row.config` 面板内按顺序展示上下文压缩配置与关闭的插件配置两个区块，均采用 `@deepseek-ai/dsh-client-ui-primitives` 原生控件。

- 上下文压缩：启用时按本行 `config.compaction`（默认 `thresholdRatio: 0.4`、`retainRatio: 0.05`，写入时附带 `retainTail: true` 并清理已废弃字段）动态挂载宿主 `@deepseek-ai/dsh-compaction-basic`，保存后经 `configEditor.edit` 持久化并热重载。
- 官方宿主行开关：采用声明式宿主行配置表（`src/official-features/catalog.ts`），只管理直接引入 DSH 宿主层的安全行，不改写预设声明。

### 受管宿主行

| 功能 | 宿主行 | 条件停用行 |
| --- | --- | --- |
| `schedule` | `schedule`、`ui-schedule` | 否 |
| `plan` | `ui-plan` | 否 |
| `present` | `deliverable-file-references` | 否 |
| `harnessDevContext` | `harness-dev-context` | 否 |
| `mcpResources` | `mcp-resources` | 否 |
| `workspaceDependencies` | `workspace-dependencies` | 是 |

- `goal` 宿主行因被官方预设内的 `command-goal`/`tool-goal` 硬依赖而排除。
- `ui-user-questions` 与 `ui-deliverables` 保持独立，不列入受管清单。

### 持久化与条件行保护

- 停用与普通行恢复均调用宿主 `ctx.pluginManager.setPluginEnabled(entryId, enabled)`，在宿主文件锁与 HMR 串行队列内更新当前 profile 的 `cordis.patch.yml` 并热重载。
- 对标记 `conditional: true` 的行（`workspace-dependencies`），恢复启用时在 `hmr.runExclusive` 内仅从 `cordis.patch.yml` 删除显式 `disabled: true` 覆写并触发 `hmr.reconcileProfile()`，回归 bundle 原始 `!!js` 条件表达式，避免写入 `disabled: false` 引发缺少 `source` 的校验错误。
- 停用本行或卸载本包后仅释放路由，已写入 profile 的禁用项保持原样。

### 状态判定

- 结合 `loader.entries()` 的真实运行状态与 `cordis.patch.yml` 显式禁用集合，将每条受管行归为 `active`、`disabled`、`conditional-off` 或 `missing`。
- 任一条受管行处于 `active` 时该功能开关为开；全部行处于 `conditional-off` 或 `missing` 时标记 `unavailable: true`。
- 所有 `status === 'disabled'` 的受管行 id 汇总输出在 `disabledRows` 字段供面板展示。

## 各功能机制

### 侧栏小工具入口

- 重启按钮与清理会话按钮注册到 `sidebar.footer.action`，入口包裹层带 `data-dsh-part="entry"` 与 `data-rail`。
- 两个按钮使用宿主 `Tooltip`，悬停与键盘聚焦立即显示与 `aria-label` 一致的提示：展开侧栏时位于图标上方，窄栏时位于图标右侧，弹层挂载到 `document.body`。按钮与图标不携带原生 `title` 提示。
- 确认对话框、重启遮罩或清理面板打开时抑制提示。
- 窄栏下页脚动作纵向居中排列，任一入口单独启用时同样生效。

### 清理会话

- 面板从 Workspace 与会话列表读取数量：未置顶、未归档且未受保护的会话数，已归档且仍有日志的会话数。
- 会话列表读自 `ctx.sessions.list`；`ctx.sessions` 是服务本身，列表挂在它的 `list` 上。
- 清理分两阶段：`workspaceRegistry.archiveSession(id)` 逐个归档，然后一次性扫描会话日志根目录（优先 `sessionPersistence.config.root`，缺失时回退 `<DSH home>/sessions`）建立目录索引并删除已归档空闲会话的 `<cwd key>/<session id>` 目录。
- `keepIds` 是受保护的会话，主机侧永不处理：`retainedBy` 中 `mainView`、`sidebarChat`、`sidebarView` 任一大于 0 即为打开，再沿 `parentId` 并入全部祖先。
- 归档会通知前端释放会话，所以宿主在归档前记录仍在内存的会话，删除阶段把这些会话计入 `deferred`。Session store 在删除时仍持有的会话同样计入 `deferred`，日志留到宿主释放后再删。
- 删除是永久的，所以按钮需要两次点击确认。

### 清理推理块

- 注册一条消息投影 `plugin:dsh-plugin-practical-tool-bundle/reasoning-reset`。
- 在 `agent/request-finish`（且 `reason.kind === 'error'`、未中止）里识别两类 400：签名属于另一段对话、加密内容无法解密。命中后写入一条记录（列出要改写的 assistant 消息序号）并返回 `{ kind: 'retry' }`。
- 投影只改模型可见历史：去掉 reasoning 块，并丢弃 `source.replayState`。日志与用户看到的对话不变。
- 每个 turn/step 最多处理一次，避免与循环互相触发。

### Claude 技能

- 从会话 cwd 向上找含 `.git` 的目录作为项目根，扫描 `.claude/skills` 下的 `<name>/SKILL.md` 与扁平 `<name>.md`。
- frontmatter 提供名称、描述、路由文本、元数据与两个调用开关；缺描述或名称非法的技能被跳过。
- 注册为 rank 150 的只读 provider，来源名 `claude`；`fs.watch` 在文件变化后刷新技能目录。

### 重启

- 网页场景：写重启计划（入口、argv、cwd、端口、日志路径），detached 启动 `assets/launcher.cjs`，600ms 后退出当前进程；launcher 等旧进程释放端口再启动新进程。
- 桌面场景：生成 VBS 交给 `explorer.exe`，由它在应用进程树之外关闭应用并重新启动。
- 页面轮询 `/restart/info`，`pid` 或 `startedAt` 变化即刷新；超过阈值进入「较慢」提示并继续轮询。

### 性能优化

- 前端分包启用时向 `<head>` 注入 `<style id="dsh-perf-optimization-style">`，关闭左右侧边栏开关期间的渐变与过渡动画：
  - 主框架与手柄：`div:has(> [data-rightbar-col])[data-animating]` 与 `> [data-side]` 禁用列宽及手柄位置过渡；
  - 窄屏抽屉：`[data-sidebar-drawer]` 下的 `[data-sidebar-mask]` 与侧栏列 `div:has([data-sidebar-toggle])` 禁用遮罩透明度与抽屉位移动画；
  - 左侧边栏：`[data-sidebar-animating]`、`[class*="fading"] > *` 禁用宽度与收起渐隐过渡，`[class*="wide"]`、`[class*="railIn"] *` 禁用展开透明度渐显（`wide-in`）与窄轨切入动画；
  - 右侧边栏：`[data-sidebar-right-panel]` 内 `[data-dockkit-host="dock"]`、`[data-dockkit-empty]`、`[data-dockkit-divider]` 禁用停靠滑动过渡。
- 停用或卸载时移除 `<style id="dsh-perf-optimization-style">`，恢复宿主默认渐变与过渡。
- 通过 `ctx.inject(['sidebarRightTabs'], ...)` 读取宿主可选注册表，为 `terminal` 标签页定义写入可配置的 `keepMounted: true`，并订阅注册表变化为晚注册或热重载的定义补写；宿主已设为 `true` 时保持原值。
- 停用「性能优化」行或卸载插件时取消订阅并将修改过的定义恢复为原属性描述符；注册表接口缺失、定义不可扩展或属性不可写时跳过并输出警告日志。

### 经典 Markdown 样式

- 前端分包 `client.classic-markdown.js` 启用时向 `<head>` 注入 `<style id="dsh-classic-markdown-style">`，作用域限定在宿主 `MarkdownText` 的 `div[class*="_markdown"]:where([class$="_markdown"], [class*="_markdown "])` 根容器内，通过 `[data-markdown-variant="compact"]` 区分标准正文与紧凑变体，排除 `FileTypeIcon` 的 `<svg>`、轨迹页 `_markdownPayload`/`_markdownPreview` 包裹容器及非 Markdown 界面。
- 样式表全部复用宿主 `--dsw-*`、`--ds-*` 与 `--dsh-*` 令牌，覆盖标题字号与加粗字重、正文强调、蓝色链接与文件引用、浅底带边框行内代码、2px 左边框引用块、段落与列表排版及图片无描边，自动跟随明暗主题与内容字号设置；标题字重与列表项间距规则的特异性保持高于宿主 `MarkdownText` 基础规则且低于宿主轨迹页紧凑排版规则，确保系统提示词与记录预览维持宿主紧凑字号与间距。
- 关闭「体验优化」中 `classicMarkdown` 开关或停用整行时，样式表随 fiber 释放立即从 `<head>` 移除并还原宿主默认渲染。

### 快捷继续会话

- 「体验优化」行的 `continueSession` 开关默认开启，控制前端分包 `client.continue-session.js` 与宿主子插件 `continue-session`。
- 分包通过 `conversation.composer.bar` 槽位订阅定位 `module` 为 `@deepseek-ai/dsh-client-ui-conversation` 的内置条目，可逆包装其组件，保留宿主输入框原有子槽位与交互。
- 包装层订阅当前会话事件窗口，存在至少一条 `user/message` 来源为 `user` 或 `assistant/message` 时，用内部失败序号合成 `conversationContinuation` 投影，让宿主输入框按自身空闲、草稿、附件、队列、阻止、权限与子代理规则显示继续三角。
- 点击继续三角时实时判定事件窗口：最新用户输入后最近助手消息的最后一个内容块为非空 `text` 时，经宿主公开 `session.beginSubmission` 注册本地提交回执并携带 `requestId` 调用 `prompt` 发送用户消息 `continue`；接口缺失时直接调用 `prompt`；否则在宿主给出真实失败序号时调用宿主继续回调，合成状态 POST `/api/dsh-practical-tools/continue-session` 路由。
- 文本继续在发送成功、非文本空继续在路由受理、宿主继续在调用继续回调后，通过当前会话输入框卡片 `[data-composer-session]` 定位祖先 `[data-conversation-scroll]` 并滚动到物理底部，由宿主现有滚动策略恢复底部跟随；请求失败或跳过时不改变滚动位置。
- 宿主继续路由在 `connection` 与 `sessionController` 就绪时注册，经 `sessionController.resolveAgent` 解析空闲会话 Agent，再用 `agent.runMaintenance` 与 `agent.followup` 提交 `content: []`、来源 `retry` 的空用户消息；运行中、存在待处理真人输入或提交失败返回 409/500。
- 进行中的继续请求按会话防重，前端路由失败记录告警，模型请求失败由宿主会话错误提示呈现。关闭开关或停用行时释放路由、还原条目组件与描述符并刷新槽位。

### 更宽的右栏

- 前端分包 `client.rightbar-overlay.js` 启用时向 `<head>` 注入 `<style id="dsh-rightbar-overlay-style">`，在宿主 frame 上写 `data-ptb-rightbar-overlay="on"` 与 `--ptb-rightbar-width`，样式限定在该属性作用域内：紧邻 `[data-rightbar-col]` 的中间列 `grid-column: 2 / -1` 跨占第二、三列保持原宽度，右侧栏面板以 `--dsh-sidebar-right-panel-width: var(--ptb-rightbar-width) !important` 覆盖宽度，`[data-rightbar-col]` 设为 `pointer-events: none` 让出对话区点击，宿主右侧栏手柄按覆盖宽度重定位。
- 宽度计算集中在 `resolveRightbarOverlayState`、`clampRightbarOverlayWidth` 与 `dragRightbarOverlayWidth`：上限为框架宽度减左侧栏渲染宽度，下限为 300px 与可用宽度的较小值；无已保存宽度时依次取宿主 `dsh.layout.widths` 中的 `rightbar` 与宿主面板行内宽度，均缺失时取框架宽度 45%。
- `ResizeObserver` 监听框架与左侧栏渲染宽度，左侧栏展开、收起或拖宽后即时收缩覆盖宽度；宿主全屏标记 `data-rightbar-fullscreen`、窄屏（框架宽度小于 768px）或 frame 缺失时不写覆盖标记，保持宿主全屏表现。
- 捕获阶段接管 `[data-side="rightbar"]` 手柄的 `pointerdown`，阻止宿主按 70% 上限夹取的拖拽，按指针增量逐帧写入宽度与偏好，指针释放后保存到 `localStorage` 键 `dsh-practical-tools.rightbar-overlay.width`；右侧栏撑满到左侧栏边界时右侧栏手柄只占边界右侧、左侧栏手柄左移 4px，避免两个手柄重叠。
- 关闭「体验优化」中 `rightbarOverlay` 开关或停用整行时，移除样式、frame 标记、自定义属性、监听与本地宽度偏好读取，立即恢复宿主默认的挤压表现；停止监听或卸载后不再修改 `dsh.layout.widths`。

### 非正常结束 Turn 允许 Fork

- 前端分包 `client.extend-turn-fork.js` 通过 `ctx.slots.subscribe('conversation.chat.node', ...)` 定位 `options.key === 'turn-tail'` 的宿主条目并可逆包装其 `component`，保留宿主原有 `renderSlot` 子槽位（`conversation.chat.turnTail`、`conversation.chat.assistant-actions`）、用量面板、8 语言字典与显隐规则，不新增或删减任何 Fork 入口位置。
- 包装层清除 `node.data.branchUnavailable` 标记，并通过 `WeakMap` 缓存的 `ChatSnapshot` 投影仅将 `nodes.get()` 返回节点的 `anchorSeq` 置为 `-Infinity`，解除 `hasLaterChatNode` 导致的按钮置灰禁用限制。
- 对 `reason.kind === 'interrupted'` 的 Turn，优先以 `turn/end.seq` 调用 `uiWorkspace.forkSession`；若冷读合成事件未落盘导致失败，跳过末尾合成 `turn/end`、`step/end` 与 `interrupted-tool-result-*` 并以最后一个真实已落盘事件序号重试分叉并打开子会话。
- 关闭「体验优化」中 `extendTurnFork` 开关或停用整行时，还原宿主原组件并刷新槽位版本，立即恢复 DSH 原生禁用行为。

### 右栏能力增强

- 目录资源打开重定向：`dir-resource-open.ts` 在 `mountSidebarRightFeatures` 内可逆包装宿主 `sidebarRight.openResource` 与 `openResourceIn`；本地文件资源地址先经 `/ops/resolve` 判定目录类型，目录等于会话工作区根目录时打开或聚焦宿主原生 `files` Tab，其他目录复用同目录已打开的 `dsh-sft-dir-browser` Tab 并以 `{ reveal: true }` 聚焦展开，或按 `params.dir` 新建并透传放置选项；文件、远程 `hostId` 地址、非文件资源与解析失败均交给宿主原打开方法。
- 隐藏项默认开启：`hidden-files.ts` 通过 `ctx.slots.entries('sidebar.right.pane.tab')` 读取宿主 `setSearchPreferences` 为未手动关闭的工作区开启 `showHidden`，订阅工作区与会话变动同步新工作区，并记录单工作区手动关闭选择；`collectKnownCwds` 收集工作区快照、会话初始 `cwd` 与 `workingDirectory` 投影（涵盖 `projectionsBySession`、`byId.projectionValues` 与实时会话绑定）并按 `workspaceKey` 去重。
- 正文编辑与草稿持久：向宿主 `ctx.documentPreviews` 注册 `loading: 'renderer'` 正文渲染器（并保留兜底槽位覆盖），避免磁盘变更与保存触发宿主 `loading` 或卸载重挂；草稿状态集中在模块级 `SidebarDraftStore` 中持久保存，按当前内容与磁盘内容实时判定未保存状态，并通过 `sidebar.right.pane.tab.title` 在文件图标左侧原生渲染实心圆点；未保存态点击顶栏「Markdown / HTML / SVG / CSV」按钮可直接原地实时渲染临时草稿（Markdown 复用宿主 `MarkdownText`），切回编辑态完整保留光标与撤销栈。`markdown-body.tsx` 以 `SHADOW_PRIORITY` 覆盖宿主 `MARKDOWN_BODY_ID` 正文条目并复用宿主 `MarkdownText`，保留 `[data-document-markdown]`、`[data-document-frontmatter]` 与 frontmatter 字段展示、本地图片路径解析，同时为侧边栏 Markdown 渲染态与草稿渲染预览包裹 `MarkdownDelegateProvider`；`markdown-link.ts` 按文档所在目录解析相对本地链接，构造宿主文件资源地址并复用已打开标签页，经 `sidebarRight.openResource` 打开目标文件与行号。`line-navigation.ts`、`markdown-line-map.ts` 与 `markdown-line-highlight.tsx` 结合宿主 `tab.navigation.revision`、`params.line` 与 `tab.signal` 协调对话区文件行号跳转：导航状态以 `(tabId, resourceAddress)` 复合键隔离不同会话同序号标签页与同文件副本标签页，并在 `tab.signal` 中止或新生命周期换绑时自动清理；代码/纯文本文件与处于源码编辑态的 Markdown 文件等待正文加载与编辑器就绪后将目标行滚动至视口顶部（`y: 'start'`）并以 `--dsw-alias-interactive-bg-hover-accent` 双关键帧 2 秒渐隐高亮；未打开标签页的 `.md`/`.markdown` 文件由宿主默认以渲染态打开，已打开的 `.md`/`.markdown` 标签页沿用当前展示格式，宿主渲染态通过 `sidebar.right.tab.document.action` 零 UI 控制器、草稿渲染预览态通过 `preservePreview` 在渲染容器内按源码结构定位块/列表项/表格行/代码行/frontmatter 并滚顶高亮（超长文件自动触发滚动分页，渲染正文未挂载时在有限动画帧内重试且成功高亮后才提交 `revision`），重复点击同行号立即重启淡出动画，切换 Tab 重挂不误触发。`installViewerMenuCoordinator` 通过 `[data-rightbar-col]` 及其父容器浅层观察感知右侧栏挂载与重建，并在 `document.body` 直接子节点浅层捕获顶层门户弹层。
- 选区信息：`selection-info.ts` 按 Unicode 码点统计主选区文本字数并格式化 1-based `L行:C列-L行:C列` 范围；`editable-document.tsx` 在 `onSelectionChange` 入口更新选区摘要，在工具栏语言标签紧邻右侧、操作按钮左侧以主文本色与较重字重展示中文 `N字, L行:C列-L行:C列` 或英文 `N chars, L行:C列-L行:C列`，空选区、切换文件与临时草稿渲染态隐藏，窄宽度单行省略。
- 统一保存与关闭保护：`Ctrl/Cmd+S`、保存图标、「保存更改」弹窗的「保存并关闭」与 Diff 保存全部收敛至 `requestUnifiedSave`；无改动静默跳过，遇磁盘冲突统一原地切换为「取消 / 覆盖 / 打开 Diff」确认框（复用同一模态遮罩容器无闪烁）。「打开 Diff」在当前面板直接新开独立 Diff Tab（不分栏），左侧在红色差异块之外通过独立操作列（字号继承正文）提供向右箭头整行替换并支持 `Ctrl/Cmd+Z` 撤销，且原编辑 Tab 内容变化时 Diff 左侧草稿实时联动更新。
- 注释切换：编辑态提供 `Ctrl/Cmd+/`、`Ctrl/Cmd+?` 与 `Ctrl/Cmd+Shift+/` 切换当前行或选区覆盖行注释；行注释按选区独立判断添加或取消，跳过空行并保留每行缩进。注释语法按语言扩展优先、文件路径回退解析，覆盖全部可编辑后缀、`.env` 等隐藏配置文件与 `Dockerfile`；无行注释语法时按块注释包裹选中文本或当前行，纯文本保持原样；只读视图、渲染预览与 Diff 只读面板不修改内容，单次操作可撤销。桌面端宿主会优先分发 `shortcuts.open` 命令，`host-shortcut-bridge.ts` 在该命令有效绑定为注释键位时包装其 `resolve`，焦点位于已注册的编辑器 `.cm-content` 正文且无模态弹窗时转交 `editor-shortcut-bridge.ts` 注册的注释切换回调并消费按键，只读与无注释语法文件静默消费；焦点位于编辑器外时保持宿主默认，停用、宿主改绑或重注册命令后还原原实现。
- 正文字号联动：`font-size.ts` 直接向页面注入绑定宿主 `--dsh-content-font-size`（自适应行高 `1.6`）的样式，仅作用于右侧文档正文区域。
- 悬停引用：`hover-mention.ts` 通过纯 CSS 伪元素挂载在文件树文件与文件夹行的主操作元素（`button::after` / `span::after`）紧邻名称右侧展示 `@`，竖直内边距为 0、字号继承文件名字号并以 `align-self: stretch` 顶满操作区高度，由文档级 `pointermove` 与 `pointerout` 热区检测（纵向覆盖整行高度并加宽水平命中区）在指针悬停 `@` 自身时切换宿主成功色令牌；点击在文档捕获阶段按热区坐标拦截并读取行所属 `[data-sidebar-right-session]` 会话，复用宿主 `sessions.binding` 与 `conversation.input.for` 的 `canInsertReferences`、`addReferences` 与 `focus`，在光标处写入与原生右键「添加到对话」一致的引用芯片并保持选区不变。
- 选中文本引用与点击跳转：`text-quote-popover.ts` 在文件无未保存修改时监听代码编辑态与 Markdown 渲染态的非空选区，展示与宿主 `dsh-message-quotes` 风格一致的「引用文本 / Quote text」浮窗；点击时通过 `text-quote-format.ts` 生成带绝对路径与 1-based 行列的引用 `[<绝对路径> <起始行>:<起始列>-<结束行>:<结束列>](<转义文本>)`，借 `addReferences` 插入原子引用芯片（标签展示 `<文件名> <起始行>:<起始列>-<结束行>:<结束行>`，与宿主 `@` 芯片保持一致）；`text-quote-integration.tsx` 注册非键盘触发 `inputTriggers` 源（`dsh-sft-text-quote`）、`uiConversation.userText` 规则与 `conversation.user.text.node` `ReferenceChip` 渲染器，点击输入框或已发送消息中的引用芯片均经 `text-quote-jump.ts` 复用已有 Tab 打开文件、切至代码模式并按钳制后的 1-based 行列范围滚动选中。
- 文件树操作与路径栏跳转：通过宿主 `ctx.contextMenus.register` 为 `file` 与 `directory` 目标注册新建文件、新建文件夹、复制、粘贴、重命名与删除，直接复用 `@deepseek-ai/dsh-client-ui-primitives` 的 `Input`、`Modal`、`Button`、`PathLabel` 与线性图标。`folder-open.ts` 在文档捕获阶段跟踪 `contextmenu` 与 `keydown`（`ContextMenu`、`Shift+F10`）手势来源，`context-menu.tsx` 仅在来源匹配右侧文件树文件行（`li[data-files-entry="file"][data-files-path]`）、目录行（`li[data-files-entry="directory"][data-files-path]`）或文件树/目录浏览页根目录路径栏（`[data-files-page], [data-dsh-sft-dir-page]` 内 `[data-files-path]:not([data-files-entry])`，含空白区域转发）时返回操作项，排除对话区 Markdown 文件链接（`.GRA1Wq_fileMention.GRA1Wq_fileLink`）、工具调用行、引用芯片与文档预览路径栏等非文件树目标。上方 `[data-files-path]:not([data-files-entry])` 与 `[data-textpreview-path]` 常驻展示两态轻量输入框，支持直接选中复制与回车跳转并在提交、取消、失焦、聚焦偏离或路径变化时重置为当前路径（对 Windows 盘符与 UNC 路径统一归一化为 `\` 展示以消除宿主 `stat` 返回前后的斜杠跳变）；会话当前目录经 `session-cwd.ts` 按宿主 `workingDirectory` 投影优先、初始 `cwd` 回退解析，路径栏、工作区根目录保护、目录浏览与文本引用统一使用该目录。目标为非默认工作区的有效目录时，通过 `dsh-sft-dir-browser` 扩展 Tab 复用宿主 `sidebar.files.tree` 工厂呈现目录树并缓存展开态、搜索态与静默刷新，浏览树（`buildDirBrowseTreeState`）与搜索结果树（`buildDirSearchTree`）按 `showHidden` 过滤隐藏条目并对传入工厂的可见条目仅传递 `meta: { kind }`，使 `.` 开头文件与文件夹以与宿主原生 `files` Tab 一致的原色展示；其顶栏与原生 `files` Tab 同步提供常驻路径输入框、刷新、搜索切换（`dir-search-bar.tsx`、`dir-search-model.ts` 与后端 `/ops/search` 纯 Node 递归搜索，支持 `.gitignore`、排除规则、隐藏项开关与 `highlight` 高亮结果树）以及外部应用打开拆分按钮（`dir-open-in-app.tsx` 消费宿主 `open-in-app/*` 路由并共享 `localStorage['dsh.open-in-app.choice']`）。重命名同步迁移 `SidebarDraftStore` 并通过 `replaceTab` 原地替换关联 Tab；删除联动关闭关联 Tab 并沿用未保存关闭确认保护；单级或多级新建文件/文件夹成功后通过 `tree-path-expand.ts` 派生完整待展开目录链（新建文件展开至直接父目录，新建文件夹含自身直接展开），经 `notifyFileTreeChanged` 合并更新 `dsh-sft-dir-browser` 的 `expanded` 状态并在原生文件树与预览旁文件树内结合 `MutationObserver` 逐级展开折叠目录。聚焦文件树且非文本输入态时支持 `F2`、`Delete` 与 `Ctrl/Cmd+C/V`，空白区域支持右键根目录菜单与聚焦粘贴；原生 `files` Tab 与 `dsh-sft-dir-browser` Tab 均支持 `Ctrl+F`（macOS `Cmd+F`）展开并聚焦当前 Tab 搜索框（含顶栏路径栏失焦复位与多分栏隔离），编辑器、终端、弹窗与对话区保持原有快捷键行为。子文件夹行右键菜单提供「在新tab打开」，Ctrl/Cmd+左键点击同样触发；当前会话已有该目录的目录浏览 Tab 时聚焦已有 Tab，否则经 `/ops/resolve` 校验目标后新建；文件行、工作区根目录与页面顶部路径标签不提供该操作。
- Shell 卡片输入与快捷键增强：`terminal-shortcuts.ts` 在文档捕获阶段拦截焦点位于 `[data-sidebar-terminal]` 内 `.xterm` 的按键事件，通过非冒泡 `copy` 事件探测 xterm 真实选区文本，借非冒泡 `mousedown` 与 `mouseup` 清除选区，以 `.xterm-helper-textarea` 的 `readOnly` 属性判定终端可写态，并由 `terminal-input-model.ts` 纯函数模型结合 `DomRenderer` 视口行（`.xterm-rows`）、光标（`.xterm-cursor`）与选区矩形（`.xterm-selection`）解析活动提示符边界、Unicode 列宽偏移与软/硬换行。Windows/Linux 下 `Ctrl+C` 有选区时复制并保留选区（按住未松键期间抑制重复事件防止误发中断、所选文本仅由点击或后续编辑清除）、无选区时放行 `^C` 中断，`Ctrl+Shift+C` 仅复制；`Ctrl+V` 与 `Ctrl+Shift+V` 在可写态（含按住产生的重复按键事件）每次按键均仅停止事件传播让浏览器原生 `paste` 直接交由 xterm 完成换行归一化与括号粘贴，若同轮宏任务未触发原生 `paste` 再降级读取 `navigator.clipboard.readText()` 派发合成 `paste`，粘贴完成后按 `planTerminalPasteCompletion` 计划派发空 `paste` 清除 readline 活动选区高亮并清空隐藏输入框残留；macOS 下 `Cmd+C`/`Cmd+V` 负责复制粘贴（`Cmd+V` 同样响应重复按键事件）并保持 `Ctrl+C` 中断。在可写非全屏命令行提示符编辑态下，支持选中当前命令文本后按 `Backspace`/`Delete` 直接删除以及键入字符或粘贴时先删选区再替换（命中历史输出或提示符前缀时仅清除选区），多行或折行命令按 `↑`/`↓` 先行内上下移动光标（保留粘性列号）并在首行/末行边界放行切换历史命令，退格到达提示符起点时阻断越界删除以防止粘贴英文或中文多字节文本后误删 `$ `，并以 `TerminalUndoStack` 配合差分序列（含换行文本走括号粘贴）提供 Windows/Linux `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z`（macOS `Cmd+Z` / `Cmd+Shift+Z`）撤销重做，撤销/重做每次按键（含按住重复事件）推进一次，连续请求由 `TerminalUndoDispatcher` 基于上一请求的预期命令快照计算差分以适配终端回显滞后，新编辑、粘贴、点击、提交、中断或历史切换时清除预期；运行态与 TUI 下 `Ctrl+Z` 与方向键放行原生行为。只读或已退出终端允许复制并禁止写入，停用该行时注销全部监听与回退定时器。
- Windows 终端 UTF-8 自动注入：`src/sidebar-file-tools/index.ts` 通过 `ctx.inject(['subprocess'], ...)` 与 `ctx.effect` 挂载 `installTerminalUtf8Bridge`，在 Windows 上包装宿主 `ctx.subprocess.spawnTerminal`；当传入环境与进程环境中 `LANG`、`LC_ALL`、`LC_CTYPE` 均未设置为有效非默认区域（或 `LANG` 为 `C`/`POSIX`）且调用方未显式声明 `LANG` 墓碑时，自动补全 `LANG=C.UTF-8`（按 Windows 环境变量名大小写无关匹配），使侧栏直接启动 Git Bash 或在默认终端内启动 `bash -i` 时启用 `readline` UTF-8 多字节退格编辑；行停用或卸载时通过引用相等校验还原宿主原实现。

## 本包构建、依赖与本地加载

- 本包包含 8 个宿主入口（见顶部包结构表）与 30 个浏览器按需分包；构建通过虚拟模块别名插件将 `./client.sft-shared.js` 与 `./client.cm-core.js` 拆分为共享单例分包，避免多处重复打包编辑器与侧栏共享模块。
- 前端双语字典仅打包进 `dist/client.js` 向宿主注册一次，按需子分包通过 `src/client/locale-ns.ts` 共享命名空间并调用 `ctx.locale.bind(NS)` 读取译文；字典键含 `compactionConfig.*`、`officialFeatures.*` 等前缀，路由失败回答结构化 `error` 错误码由界面映射展示。
- `@deepseek-ai/schemastery` 及各 `@deepseek-ai/dsh-*` 由宿主提供并保持 external；`yaml` 属于插件自备依赖，打包进宿主共享块供 `dist/experience-optimization.mjs` 与 `dist/official-features.mjs` 共用。
- 发布资产通过 `files` 声明：`dist`、`cordis.patch.yml`、`locale/*.json`、`rows`、`assets/*`、`icon.svg`、`README.md`。
- 本地多行加载时，各插件行的 `id` 需与 `src/rows.ts` 的 `ROW_IDS` 保持一致；根行承载前端入口与聚合状态路由。
