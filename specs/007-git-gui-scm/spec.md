# Feature Specification: VS Code 风格 Git GUI 插件

**Feature Branch**: `feat/007-git-gui-scm`

**Created**: 2027-01-02

**Status**: Draft

**Affected Packages**: `packages/git-gui`

**Input**: User description: "准备填充 packages/git-gui 包的内容，实现面向 DeepSeek Harness 的 VS Code 风格 Git GUI 插件。先讨论 spec。"

## Clarifications

### Session 2027-01-02

- Q: Git GUI 的主面板和 Diff 视图应挂载在 DSH 的哪个界面位置？ → A: 挂载在 DSH 右侧栏（Right Sidebar），界面风格与功能对标 VS Code Source Control。使用 DSH 原生双分栏，所有本插件发起的打开操作自动保持「大空间内容在左侧分栏，Git 窄栏在最右侧」；用户手动 `+` 开第三方 Tab 与拖动调宽遵循宿主默认行为。
- Q: Input 区域的 Worktree 与分支展示应挂在输入框的哪个位置？ → A: 挂在输入框内部工具栏左侧（`conversation.input.left`），紧凑展示当前会话 `workingDirectory` 对应的 Worktree 与当前分支；Worktree 不可在此切换，始终跟随会话 `workingDirectory`，分支可手动切换。
- Q: 右侧栏「存储库 / Worktrees」区对 Worktree 的操作范围是什么？ → A: 列出同仓库全部已有 Worktree，仅查看和切换 Git 面板当前活跃的 Worktree，不改变会话 `workingDirectory`，也不在首版提供新建或移除 Worktree。首次进入或关闭再打开 Git 面板后，自动将当前会话 `workingDirectory` 对应的 Git 目录重置为活跃 Worktree。
- Q: 合并冲突处理、Diff 交互与远程/输出日志在首版应做到哪一层？ → A: 采用标准 VS Code 实用闭环。冲突时展示「合并更改」分组、报错弹窗并支持 Continue、Abort、打开原文件与 Stage 标记已解决，不做内置三方合并编辑器。Diff 默认 Side-by-Side 且可切换 Inline，支持 Hunk 级 Stage、Unstage、Revert 与跳转打开原文件。支持 Fetch、Pull、Push、受保护 `--force-with-lease` 二次确认与 Tag 查看，并提供「Git 输出」命令与错误日志视图。
- Q: 状态更新、共享数据与错误提示策略是什么？ → A: 通过 Git 与文件系统事件驱动推送，不使用轮询；指向同一主工作区 Git 仓库的会话与面板共享后端仓库状态数据。所有用户操作触发的 Git 错误必须收集并弹窗提示，绝不静默失败；高危破坏性操作必须弹窗二次确认。
- Q: 性能与扩展性重点是什么？ → A: 必须针对大量分支、大量 Commit 与大量未提交文件的场景进行分页、检索下推与虚拟滚动优化。

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 右侧栏 VS Code 风格 Source Control 主面板与更改树批量处理 (Priority: P1)

用户在 DSH 会话中打开右侧栏的 Git 面板，看到类似 VS Code「源代码管理」的紧凑竖栏界面，自上而下包含「存储库」「更改」「Stashes」折叠区。用户在「更改」区以树形或列表形式浏览全部未提交内容（含合并冲突、已暂存、未暂存与未跟踪），支持按单个文件、文件夹或整个分组批量执行暂存、取消暂存与放弃更改，并在顶部输入框输入提交信息后使用按钮或快捷键完成提交。

**Why this priority**: 变更查看、暂存与提交是 Git GUI 的最核心高频闭环，是整个插件成立的基础。

**Independent Test**: `[Unit: Function I/O]` 验证 `git status --porcelain=v2 -z` 解析、目录树构建与批量路径归并逻辑；`[Real-Device: DSH]` 在含多级目录、已修改/新增/删除/未跟踪文件的真实仓库中打开右侧栏 Git 面板，完成树形展开、目录级批量暂存、放弃更改确认与提交。

**Acceptance Scenarios**:

1. **Given** 当前会话工作目录位于一个存在未提交改动的 Git 仓库，**When** 用户从右侧栏 Guide 或入口打开 Git 面板，**Then** 面板展示「存储库」「更改」「Stashes」折叠区，默认以树形视图分组显示「已暂存更改」与「更改」，每条文件显示 Git 状态标记（如 M、A、D、R、U）与悬停快捷操作按钮。
2. **Given** 「更改」区以树形展示多个目录下的未提交文件，**When** 用户点击某个文件夹节点上的暂存、取消暂存或放弃更改按钮，**Then** 系统对该文件夹下对应分组的全部文件执行一次批量操作；放弃更改前弹出二次确认对话框。
3. **Given** 用户勾选树形与列表视图切换按钮，**When** 切换视图模式，**Then** 「更改」区在嵌套目录树与扁平路径列表之间即时切换，并保持当前展开或勾选状态可用。
4. **Given** 用户在提交消息框输入文本且存在已暂存变更，**When** 用户点击「提交」按钮或按下 `Ctrl+Enter`（macOS 为 `Cmd+Enter`），**Then** 执行 `git commit`，提交成功后清空输入框并即时刷新变更列表；提交按钮下拉菜单同时提供「提交并推送」「提交并同步」「修改上次提交（Amend）」「提交所有更改」。
5. **Given** 当前会话工作目录不是 Git 仓库，**When** 用户打开 Git 面板，**Then** 面板展示清晰的非仓库空状态与「初始化仓库」按钮，点击后可执行 `git init` 并立即进入正常视图。

---

### User Story 2 - 左宽右窄分栏体验与默认 Side-by-Side 的 Diff 查看器 (Priority: P1)

用户在右侧栏操作 Git 面板时，所有需要大空间的视图（Diff 对比、Git History、工作区原文件预览）都通过右侧栏双分栏让在左侧，而较窄的 Git Source Control 面板始终保留在最右侧。点击任意变更文件后，左侧分栏打开默认 Side-by-Side 布局的 Diff 视图，支持切换 Inline 布局、逐 Hunk 暂存/取消暂存/撤销以及打开工作区原文件。

**Why this priority**: 用户明确要求大空间留在左侧、窄 Git 栏留在最右侧，且 Diff 查看与局部暂存是日常审查代码改动的核心体验。

**Independent Test**: `[Unit: Function I/O]` 验证分栏落位规划状态机与 Unified Diff / Hunk 解析及单 Hunk Patch 构造；`[Real-Device: DSH]` 验证单栏与双栏两种初始状态下打开 Git、点击文件开 Diff、打开 History 时的左右分栏位置，验证 Side-by-Side 默认渲染、Inline 切换与 Hunk 级操作。

**Acceptance Scenarios**:

1. **Given** 右侧栏当前仅有 1 个分栏且仅包含 Guide 或空页，**When** 用户打开 Git 面板，**Then** Git 面板占据当前分栏。
2. **Given** 右侧栏当前仅有 1 个分栏且已打开非 Git 内容（如文件预览或终端），**When** 用户打开 Git 面板，**Then** 右侧栏自动向右分栏，将原有内容保留在左侧分栏，将 Git 面板放入最右侧新分栏。
3. **Given** 右侧栏当前仅有 1 个分栏且其中是 Git 面板，**When** 用户从 Git 面板打开文件 Diff、Git History 或工作区原文件，**Then** 右侧栏自动拆分为左右两栏，左侧分栏展示 Diff / History / 原文件，最右侧分栏保留 Git 面板。
4. **Given** 右侧栏已存在左右两个分栏且最右侧为 Git 面板，**When** 用户从 Git 面板再打开另一个文件 Diff 或 History，**Then** 新视图在左侧分栏打开或复用已有 Tab，不挤占最右侧 Git 面板。
5. **Given** 用户点击某条变更文件打开 Diff 视图，**When** Diff Tab 渲染完成，**Then** 默认以 Side-by-Side 左右分栏对比展示原内容与新内容，带行号与增删着色，工具栏支持切换 Inline 视图、在上下 Hunk 间跳转以及在左侧分栏打开工作区原文件。
6. **Given** 用户正在查看未暂存或已暂存文件的文本 Diff，**When** 用户点击某个 Hunk 头部上的「暂存此块」「取消暂存此块」或「撤销此块」，**Then** 仅对该 Hunk 生效（撤销此块前弹窗二次确认），提交后 Diff 与变更树即时更新。

---

### User Story 3 - 输入框工具栏左侧的 Worktree 与分支快捷控件 (Priority: P1)

用户在对话输入框底部工具栏左侧（`conversation.input.left`）随时可见一个紧凑状态控件，显示当前会话 `workingDirectory` 所属的 Worktree 标识与当前分支名称。Worktree 始终锁定跟随会话 `workingDirectory` 不可在此切换；点击分支名称弹出支持搜索与虚拟滚动的分支选择器，可快速切换分支或创建新分支。

**Why this priority**: 让用户在与 Agent 对话时无需打开右侧栏即可一眼确认当前会话所在的 Worktree 与分支，并随时切换分支。

**Independent Test**: `[Unit: Function I/O]` 验证 Worktree 紧凑显示名计算与分支筛选排序逻辑；`[Real-Device: DSH]` 验证控件在 `conversation.input.left` 正确渲染、弹出面板经 portal 不被输入框容器裁剪、分支切换后输入框控件与右侧栏状态同步更新。

**Acceptance Scenarios**:

1. **Given** 当前会话工作目录位于某 Git 仓库或其联动 Worktree 中，**When** 用户查看对话输入框工具栏左侧，**Then** 控件紧凑展示当前 Worktree 名称（或主仓库标识）与当前分支名称（Detached HEAD 时显示短哈希或标签），空间受限时平滑截断并保留悬停完整路径提示。
2. **Given** 用户查看该输入框控件，**When** 用户悬停或点击 Worktree 标识，**Then** 仅展示当前会话工作目录与所属 Worktree 信息或快速打开右侧栏 Git 面板，不提供切换会话 `workingDirectory` 的操作。
3. **Given** 用户点击输入框控件中的分支名称，**When** 分支选择弹层打开，**Then** 弹层经 portal 渲染在最顶层不被裁剪，顶部提供搜索框与「新建分支」入口，下方以分组虚拟列表展示本地分支与远程分支；选中分支即执行签出并在完成后实时更新显示。
4. **Given** 当前会话工作目录不在任何 Git 仓库中，**When** 用户查看输入框工具栏左侧，**Then** 控件不展示无效分支信息（隐藏或保持安静），不占用工具栏多余空间。

---

### User Story 4 - 事件驱动实时同步、同仓库数据共享与用户操作错误弹窗 (Priority: P1)

后端以主仓库共用的 Git 元数据目录为键维护共享的仓库状态中心与事件监听器，通过长连接事件流将仓库变化实时推送给前端，不使用定时轮询。指向同一主工作区仓库的多个会话或面板共享后端状态与监听资源。任何由用户显式触发的 Git 命令失败，都必须被完整收集并以错误弹窗清晰呈现，绝不静默失败。

**Why this priority**: 事件驱动和跨会话数据共享直接决定插件的实时性、系统资源占用与多会话一致性；显式错误收集弹窗直接保障 Git 操作的可靠性与可诊断性。

**Independent Test**: `[Unit: Function I/O]` 验证共享协调器按 `gitCommonDir` 复用与引用计数释放、防抖合批推送、以及错误结构化收集模型；`[Real-Device: DSH]` 在外部终端执行 `git add` / `git commit` / `git checkout` 后验证面板自动刷新且零轮询请求，触发冲突或非法操作验证错误弹窗弹出且可展开完整输出。

**Acceptance Scenarios**:

1. **Given** 面板已连接后端事件流，**When** 外部终端或 Agent 在该仓库执行文件修改、暂存、提交、切换分支、Stash 或 Worktree 变更，**Then** 后端捕获 Git 元数据或工作树文件系统事件并经防抖合批后通过长连接主动推送最新状态，前端自动刷新，网络面板无周期性轮询请求。
2. **Given** 两个不同的 DSH 会话或两个浏览器标签页均指向同一主工作区 Git 仓库（或其不同 Worktree），**When** 它们同时订阅仓库状态，**Then** 后端共享同一主仓库协调器与公共元数据缓存（如分支、标签、提交历史、Worktree 列表），仅在最后一个订阅断开后释放监听器。
3. **Given** 用户在界面触发任何 Git 写操作或查询命令（如 Commit、Checkout、Pull、Push、Merge、Reset、Revert、Stash、创建分支），**When** 命令返回非零退出码或执行异常，**Then** 前端立即弹出错误对话框，展示简明错误标题、Git 原始错误摘要、可展开的完整命令与 stderr 内容，以及「打开 Git 输出」入口，不静默忽略。
4. **Given** 后台事件监听触发的自动刷新因瞬态原因失败（例如仓库正存在 `index.lock`），**When** 刷新失败，**Then** 不弹出模态错误对话框打断用户当前操作，而是在面板顶部显示非阻塞状态提示并记录到「Git 输出」，待锁释放或用户点击刷新后自动恢复。

---

### User Story 5 - Worktree 列表查看与面板内活跃 Worktree 切换 (Priority: P2)

在右侧栏 Git 面板顶部的「存储库」折叠区，用户可以查看当前主仓库关联的所有 Worktree（显示路径、目录名、当前分支、是否存在未提交改动及「当前会话」徽标）。用户可以在面板内切换当前活跃的 Worktree，以便在不改变当前会话 `workingDirectory` 的前提下，检视和操作其他 Worktree 的更改、分支、Stash 与提交。当用户首次进入或关闭 Git 面板后重新打开时，活跃 Worktree 自动复位为当前会话 `workingDirectory` 对应的 Git 目录。

**Why this priority**: 多 Worktree 并行开发在 DSH 场景下非常高频，让用户能随时检查其他 Worktree 的改动同时避免误改会话工作目录。

**Independent Test**: `[Unit: Function I/O]` 验证 `git worktree list --porcelain` 解析及面板初始化/重开复位策略；`[Real-Device: DSH]` 在包含主工作区与联动 Worktree 的仓库中验证切换活跃 Worktree、操作目标 Worktree 变更而不影响会话 `workingDirectory` 与输入框控件，以及关闭再打开 Git 面板后自动复位。

**Acceptance Scenarios**:

1. **Given** 当前仓库存在多个 Git Worktree，**When** 用户展开右侧栏 Git 面板中的「存储库」折叠区，**Then** 列表展示全部 Worktree，标明各自目录名、分支名、脏状态指示与「当前会话」标记。
2. **Given** 用户在「存储库」区点击另一个非当前会话的 Worktree，**When** 切换完成，**Then** 右侧栏的「更改」「提交」「分支操作」「Diff」「History」均切换至所选 Worktree 上下文执行，面板顶部清晰标识当前正在操作的非会话 Worktree，而当前会话的 `workingDirectory` 与输入框工具栏左侧显示的 Worktree 均保持不变。
3. **Given** 用户曾在 Git 面板中将活跃 Worktree 切换到了非会话 Worktree，**When** 用户关闭 Git 面板 Tab 后再次打开，或首次为该会话打开 Git 面板，**Then** 活跃 Worktree 自动重置为当前会话 `workingDirectory` 对应的 Git 目录。

---

### User Story 6 - 可搜索、分页的 Git History 与 Commit 详情 Diff (Priority: P2)

用户从右侧栏 Git 面板的工具栏或「更多操作（`...`）」菜单打开「Git History」视图（自动落位在左侧大空间分栏）。视图类似 VS Code Git History 插件，包含分支/引用过滤器、多条件搜索栏、带提交拓扑图的虚拟滚动提交列表以及提交详情区。用户可点击任意提交查看完整提交元信息、该次提交修改的文件列表，并点击任意文件打开该提交对应的 Side-by-Side Diff，也可对历史提交执行创建分支、Revert、Reset 等操作。

**Why this priority**: 查看历史提交、检索变更来源、回溯单文件 Diff 以及 Reset / Revert 是日常 Git 排错与版本管理的核心需求。

**Independent Test**: `[Unit: Function I/O]` 验证 `git log` 结构化解析、分页游标、拓扑泳道布局算法与搜索参数构造；`[Real-Device: DSH]` 在包含分支合并与多条历史记录的仓库中打开 Git History，验证过滤搜索、分页加载、点击提交查看详情与文件 Diff，以及执行 Revert / Reset（带二次确认）。

**Acceptance Scenarios**:

1. **Given** 用户在 Git 面板点击「查看历史」或「显示提交图」，**When** Git History Tab 在左侧分栏打开，**Then** 顶部提供分支/范围筛选器（当前分支、全部分支、指定分支/标签）与搜索框（支持按提交消息、作者、提交哈希、文件路径检索），列表展示带拓扑连线图、分支/标签徽标、提交标题、作者与相对时间的记录。
2. **Given** 仓库包含大量历史提交，**When** 用户向下滚动列表，**Then** 列表通过虚拟滚动流畅渲染，接近底部时自动分页加载下一批提交，不一次性拉取全量历史。
3. **Given** 用户在 Git History 列表中选中某条提交，**When** 详情区加载完成，**Then** 展示完整 Commit Hash、父提交、作者/提交者与时间、完整提交说明以及本次提交的变更文件树/列表（含新增、修改、删除、重命名状态与增删行数统计）。
4. **Given** 用户点击提交详情中的某个文件，**When** 触发打开 Diff，**Then** 展示该文件在此次提交与其父提交之间的默认 Side-by-Side Diff（支持切换 Inline）。
5. **Given** 用户在某条历史提交的操作菜单中选择「从此提交新建分支」「还原此提交（Revert）」或「重置当前分支到此提交（Reset: Soft / Mixed / Hard）」，**When** 确认执行（Reset `--hard` 强制二次确认），**Then** 执行对应 Git 命令并刷新视图，若发生冲突或错误则弹出错误提示。

---

### User Story 7 - 分支管理、合并、远程同步、冲突状态与可视化 Stash (Priority: P2)

用户可以通过顶部操作栏、`...` 菜单、分支选择器和底部「Stashes」折叠区完成完整的分支与贮藏工作流：切新分支、切换分支、重命名或删除分支、合并其他分支到当前分支、拉取/推送/抓取远程更新、在发生合并冲突时查看冲突列表并继续或中止、以及以可视化列表创建、预览、应用、弹出与丢弃 Stash。

**Why this priority**: 覆盖 VS Code Source Control 菜单中最常用的协同与暂存分支能力，补全日常研发完整闭环。

**Independent Test**: `[Unit: Function I/O]` 验证分支/Stash/冲突状态解析与受保护命令构造；`[Real-Device: DSH]` 在含本地远端（bare repo）的真实测试仓库中验证 Fetch/Pull/Push、分支新建与 Merge 冲突（展示合并更改并 Abort / 解决后 Continue）、以及 Stash 的创建、文件预览 Diff、Apply/Pop/Drop。

**Acceptance Scenarios**:

1. **Given** 用户打开分支菜单或 `...` 菜单的「分支」子菜单，**When** 选择「创建分支」「从指定引用创建分支」「重命名分支」「删除分支」或「合并分支到当前分支」，**Then** 系统引导选择目标分支或输入名称并执行操作；删除分支（尤其未合并分支）前弹出二次确认。
2. **Given** 当前分支配置了上游跟踪分支，**When** 面板或操作菜单展示同步状态，**Then** 显示领先（ahead）与落后（behind）计数，支持执行「抓取（Fetch）」「拉取（Pull）」「推送（Push）」「同步（Pull + Push）」「发布分支（Publish）」以及受保护的「强制推送（`--force-with-lease`，需显式警示与二次确认）」。
3. **Given** 用户执行 Merge、Revert 或 Stash Apply/Pop 时出现合并冲突，**When** 命令返回冲突结果，**Then** 弹出错误/冲突提示对话框，右侧栏「更改」区顶部出现「合并更改」分组列出所有冲突文件，面板顶部出现冲突操作条提供「中止操作（Abort）」「继续（Continue）」；用户点击冲突文件可在左侧分栏打开原文件手动编辑，并通过「暂存（Stage）」将其标记为已解决。
4. **Given** 用户展开底部「Stashes」折叠区，**When** 存在贮藏条目，**Then** 列表展示每条 Stash 的索引、分支来源、备注消息与时间，支持展开查看该 Stash 包含的文件列表、点击文件在左侧分栏查看 Stash Diff，并支持对单条 Stash 执行「应用（Apply）」「弹出（Pop）」「丢弃（Drop，二次确认）」，以及在顶部菜单创建新 Stash（可选输入消息与是否包含未跟踪文件）。

---

### User Story 8 - 大分支/海量提交性能保障与 Git 输出日志视图 (Priority: P3)

当用户打开包含数百至上千个分支、数万条历史提交或数千个未提交变更的大型仓库时，分支选择器、提交历史、更改树与 Diff 查看器均保持流畅响应，不因全量 DOM 渲染、全量日志加载或命令行参数超长而卡顿或崩溃。同时用户可随时经 `...` 菜单的「显示 GIT 输出」或错误弹窗入口打开「Git 输出」视图，检查近期执行的全部 Git 命令、耗时、退出码与原始输出。

**Why this priority**: 大型 monorepo 与长期维护仓库是高频真实环境，性能退化会直接导致插件不可用；透明的 Git 输出日志让高级用户能快速排查任何异常。

**Independent Test**: `[Unit: Function I/O]` 验证批量路径经 stdin（`--pathspec-from-file=-`）传递不触发命令行长度上限、大 Diff 截断策略、以及分页/虚拟列表数据切片；`[Real-Device: DSH]` 在脚本生成含 500+ 分支与 2,000+ 提交的隔离测试仓库中验证列表打开、搜索与滚动响应，并验证「Git 输出」视图完整记录命令与错误。

**Acceptance Scenarios**:

1. **Given** 仓库包含超过 500 个分支与标签，**When** 用户在输入框分支控件或 Git 面板打开分支选择器并输入关键词搜索，**Then** 弹层采用虚拟滚动渲染可见项并即时过滤，不发生界面冻结，本地分支与远程分支清晰分组并支持按最近活跃或名称排序。
2. **Given** 仓库包含数千条历史提交，**When** 用户打开 Git History 或执行关键字/路径搜索，**Then** 查询下推至 `git log` 按页返回，首屏快速呈现，滚动过程稳定流畅。
3. **Given** 仓库存在上千个未提交文件，**When** 用户在更改树中对整个目录执行批量暂存或放弃更改，**Then** 后端通过标准输入路径列表（如 `--pathspec-from-file=-`）或分批安全传参执行，避免 Windows 命令行长度限制错误。
4. **Given** 用户点击超大文件（如超过单文件行数/体积阈值）或二进制文件查看 Diff，**When** Diff Tab 打开，**Then** 二进制文件显示明确提示与文件大小元信息而非乱码；超大文本 Diff 展示截断保护提示并允许用户手动选择展开加载，不阻塞页面主线程。
5. **Given** 用户在 `...` 菜单点击「显示 GIT 输出」或在错误弹窗中点击「查看输出」，**When** Git 输出面板打开，**Then** 按时间顺序展示近期 Git 命令的仓库上下文、完整命令参数、耗时、退出状态及 stdout/stderr 片段，并支持清空视图与复制日志。

---

### Edge Cases

- **非 Git 目录**：会话工作目录不在任何 Git 仓库内时，右侧栏展示可初始化仓库的空状态，输入框工具栏控件静默隐藏，不产生报错弹窗。
- **空仓库（无首次提交 / Unborn HEAD）**：刚 `git init` 尚未产生任何 commit 的仓库，分支显示初始默认分支名，暂存与未跟踪文件对比空树正常展示 Diff，Git History 显示空历史提示，Amend 选项置灰不可用。
- **Detached HEAD 状态**：输入框控件与面板清晰标识 Detached HEAD 及当前短提交哈希，仍支持正常提交、从当前点切新分支、查看历史与恢复分支。
- **进行中的 Git 特殊状态**：仓库处于 Merging、Rebasing、Cherry-picking 或 Reverting 中途状态时，面板顶部展示当前状态横幅及对应的 Continue / Abort 快捷动作。
- **并发 `index.lock` 锁冲突**：外部进程正在执行 Git 写操作导致后台自动刷新遇到锁文件时，自动刷新静默退避重试并在顶部展示轻量提示而不弹模态框；若用户主动发起的写操作因锁文件失败，则弹出错误对话框清晰说明原因。
- **远程鉴权失败或无网络**：全部远程命令（Fetch / Pull / Push）禁用交互式终端提示（如关闭 `GIT_TERMINAL_PROMPT`），鉴权失败或网络超时立即失败并弹窗呈现原始 stderr，绝不无限挂起。
- **特殊文件路径**：路径含空格、引号、中文/Unicode、符号链接或重命名（`R`）的文件在状态解析（`-z` NUL 分隔）、目录树展示、Diff 加载与批量操作中均保持精确不乱码、不截断。
- **Worktree 被外部删除或损坏**：某 Worktree 目录被外部删除但仍残留在 `git worktree list` 中时，列表将其标注为不可用/缺失，切换或操作时给出清晰错误提示，不导致整个插件崩溃。
- **宿主缺少可选服务或浏览器无右侧栏**：按 DSH 插件规范通过 `ctx.inject` 按需挂载各槽位，缺失对应服务时优雅降级不抛未捕获异常。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001（右侧栏面板注册与结构）**：系统 MUST 在 DSH 右侧栏注册 Git Source Control 页面 Tab（含 Guide 入口卡片与图标），界面风格对齐 VS Code「源代码管理」与 DSH 原生主题令牌，自上而下提供可折叠的「存储库」「更改」「Stashes」区域以及顶部操作栏与 `...` 更多操作菜单。
- **FR-002（左宽右窄分栏落位策略）**：系统 MUST 将文件 Diff、Git History、Git 输出与原文件预览作为右侧栏独立 Tab 管理；所有由本插件发起的打开动作 MUST 遵循「大空间在左，Git 窄栏在最右」规则：
  - 当前单栏为空或 Guide 时，打开 Git 面板占据当前栏。
  - 当前单栏已有其他内容时，打开 Git 面板自动向右分栏并置入最右侧分栏。
  - 当前单栏仅含 Git 面板时，从 Git 面板打开 Diff、History、Git 输出或原文件，自动拆分为左栏展示目标视图、右栏保留 Git 面板。
  - 当前已有双栏且 Git 位于右栏时，上述大空间视图在左侧分栏打开或复用。
- **FR-003（更改树形/列表视图与批量操作）**：系统 MUST 按「合并更改」「已暂存更改」「更改」分组展示未提交文件，支持树形视图与扁平列表视图切换，支持按文件、目录节点与分组级别执行批量暂存（Stage）、取消暂存（Unstage）与放弃更改（Discard），并通过安全批量传参避免命令行长度超限。
- **FR-004（提交工作流）**：系统 MUST 提供提交消息输入区（提示当前目标分支与提交快捷键）及主提交按钮与下拉菜单，支持 `Ctrl+Enter` / `Cmd+Enter` 快捷提交，支持 Commit、Amend、提交所有更改、提交并推送与提交并同步。
- **FR-005（Diff 查看器与 Hunk 级操作）**：系统 MUST 提供默认 Side-by-Side 且可切换 Inline 的文件 Diff 查看器，支持工作区未暂存、已暂存、历史提交与 Stash 文件对比；支持 Hunk 上下跳转、打开工作区原文件，以及针对工作区/暂存区文本 Diff 的 Hunk 级 Stage、Unstage 与 Revert；对二进制文件与超大 Diff 提供安全展示与截断保护。
- **FR-006（输入框工具栏 Worktree 与分支控件）**：系统 MUST 在 `conversation.input.left` 注册紧凑状态控件，始终跟随当前会话 `workingDirectory` 展示对应 Worktree 标识（不可在此切换）与当前分支名称（可点击手动切换）；弹出层 MUST 通过 portal 渲染至 `document.body` 以避免被 composer 容器裁剪。
- **FR-007（Worktree 检视与切换）**：系统 MUST 在右侧栏「存储库」折叠区列出同一主仓库关联的全部已有 Worktree 并标注当前会话所在项；允许用户在 Git 面板内切换活跃 Worktree 以查看和操作目标 Worktree，且 MUST NOT 修改当前会话的 `workingDirectory`；首次进入或关闭再打开 Git 面板后，活跃 Worktree MUST 自动重置为当前会话 `workingDirectory` 对应的 Git 目录。
- **FR-008（事件驱动更新与同仓库共享）**：系统 MUST 在宿主端按主仓库共用 Git 目录（`gitCommonDir`）维护共享仓库协调器与状态缓存，通过监听 Git 元数据与工作树文件系统变更事件（配合防抖合批与操作后精准刷新）经长连接事件流主动向前端推送状态变化，MUST NOT 使用周期性定时轮询；同一主仓库的多个会话与视图 MUST 共享后端协调器与公共数据。
- **FR-009（用户操作错误弹窗与 Git 输出日志）**：系统 MUST 捕获所有由用户显式触发的 Git 操作错误并以模态错误弹窗展示（含错误摘要、可展开完整命令与 stderr、跳转「Git 输出」入口），MUST NOT 静默失败；后台自动刷新遇到的瞬态错误 MUST 以非阻塞状态提示并记入「Git 输出」日志；系统 MUST 提供「Git 输出」视图展示近期命令执行记录。
- **FR-010（破坏性操作二次确认）**：系统 MUST 在执行任何不可逆或高风险操作前弹出明确二次确认对话框，范围至少包括：放弃单文件/目录/全部更改（Discard）、撤销 Hunk（Revert Hunk）、删除未跟踪文件、Reset `--hard`、删除分支、丢弃 Stash（Drop）以及受保护强制推送（`--force-with-lease`）。
- **FR-011（分支管理与合并）**：系统 MUST 支持切换本地/远程分支、创建新分支（从当前 HEAD 或指定分支/提交）、重命名分支、删除分支、以及合并其他分支到当前分支；合并、Revert 或 Stash 发生冲突时，MUST 展示冲突状态横幅与「合并更改」分组，支持打开原文件、暂存标记已解决、继续（Continue）与中止（Abort）。
- **FR-012（远程同步与非交互安全）**：系统 MUST 支持 Fetch、Pull、Push、Sync（Pull + Push）、发布无上游分支以及受保护 `--force-with-lease` 推送，并展示当前分支与上游分支的 ahead/behind 计数；全部 Git 进程 MUST 以非交互模式执行，禁止挂起等待终端输入。
- **FR-013（可视化 Stash 管理）**：系统 MUST 在「Stashes」折叠区列出全部 Stash 条目，支持新建 Stash（可填备注并选择是否包含未跟踪文件）、展开查看单条 Stash 的变更文件列表、点击文件查看 Stash Diff、以及执行 Apply、Pop 与 Drop。
- **FR-014（可搜索分页 Git History 与历史操作）**：系统 MUST 提供类 VS Code Git History 的提交历史视图，包含提交拓扑图、分支/范围筛选器、多条件服务端检索（提交信息、作者、提交哈希、文件路径）、按页加载与提交详情区（元信息与变更文件列表、单文件 Diff）；支持对历史提交执行新建分支、Revert 与 Reset（Soft / Mixed / Hard）。
- **FR-015（大规模分支与提交性能优化）**：系统 MUST 对分支选择器、提交历史列表、更改文件树等潜在长列表采用虚拟滚动与按需分页/服务端搜索，确保数百上千分支、数万历史提交与数千变更文件下保持流畅交互，不在单次请求中无界拉取全量提交历史或全量文件内容。
- **FR-016（双语国际化与主题一致性）**：系统 MUST 经前端 locale 字典（`src/client/locales.ts`）与包元数据（`locale/zh.json`、`locale/en.json`）提供完整且键集一致的中英双语文案，严禁硬编码界面字符串，全部样式 MUST 复用 DSH 主题令牌（`--dsw-alias-*`）适配明暗主题切换。

### Key Entities

- **RepositoryGroup**：由主仓库 `gitCommonDir` 唯一标识的共享仓库聚合体，持有公共引用数据（分支、标签、远端、Worktree 清单、提交历史查询入口）与共享事件分发器。
- **WorktreeContext**：隶属某一 `RepositoryGroup` 的单个工作树实例，包含绝对路径、目录名、是否为会话当前工作目录、HEAD 分支/游离提交状态、上游 ahead/behind 计数、进行中的特殊操作状态（如 merging/rebasing/reverting）及工作区变更快照。
- **WorkingTreeChange**：工作树中的单条文件变更记录，包含规范化相对路径、原路径（重命名时）、分组类别（冲突 / 已暂存 / 未暂存与未跟踪）及索引/工作树状态码。
- **DiffDocument & DiffHunk**：一次文件对比的结构化结果，包含新旧路径、是否二进制、是否因超限截断、Hunk 列表（含新旧起止行号、行级增删类型与用于局部操作的原始 Patch 文本）。
- **BranchRef**：本地或远程分支引用，包含短名称、完整引用名、是否当前分支、关联上游分支、ahead/behind 计数及最新提交时间戳（用于排序与筛选）。
- **CommitEntry**：历史提交记录，包含完整与短哈希、父哈希列表、作者、时间、标题、分支/标签装饰符及拓扑泳道元数据。
- **StashEntry**：贮藏条目，包含索引（如 `stash@{0}`）、来源分支、消息、时间戳及按需加载的文件变更清单。
- **GitOperationLog & GitErrorReport**：每次 Git 执行的结构化日志条目（仓库、命令参数、开始时间、耗时、退出码、输出摘要）与用户操作失败时弹窗消费的错误报告对象。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001（核心闭环端到端可用）**：在真实 DSH 宿主中，用户无需借助终端即可通过本插件完整完成「查看树形更改 → 批量或 Hunk 级暂存 → Side-by-Side 审查 Diff → 输入消息提交 → 创建/切换/合并分支 → Stash 管理 → 查看并搜索历史提交 → 拉取/推送远端」全流程，且全程浏览器控制台报错为 0。
- **SC-002（分栏与入口布局达标）**：在单栏空、单栏已有其他内容、单栏仅有 Git、双栏已有 Git 四种典型场景下，经本插件打开 Git 面板、Diff、History 与原文件时，100% 满足「大空间在左侧分栏、Git 窄栏在最右侧」落位预期；输入框工具栏左侧控件在会话切换工作目录时准确同步 Worktree 与分支，弹层无裁剪。
- **SC-003（Worktree 隔离与复位正确）**：在多 Worktree 仓库中，切换面板活跃 Worktree 操作其他目录时，会话 `workingDirectory` 与输入框 Worktree 显示 0 偏移；关闭重开 Git 面板后 100% 自动复位至会话 `workingDirectory` 对应 Worktree。
- **SC-004（零轮询事件驱动与跨会话共享）**：外部修改仓库文件或提交后，面板在 1 秒内通过长连接事件自动更新，闲置期间周期性轮询请求数为 0；同一主仓库的两个订阅端复用同一后端协调器实例，全部关闭后监听句柄清理为 0。
- **SC-005（错误零静默与高危保护）**：100% 的用户主动触发 Git 失败操作均弹出含完整可展开错误细节的弹窗，0 例静默失败；100% 的约定破坏性操作均受二次确认保护；后台自动刷新瞬态错误不弹模态框打断用户。
- **SC-006（大仓库性能指标）**：在包含至少 500 个分支与 2,000 条提交的隔离测试仓库中，分支选择器打开与关键词过滤响应在 300ms 内完成，Git History 首屏分页加载在 500ms 内完成且虚拟滚动过程无明显掉帧；一次性对 500+ 个未提交文件执行批量暂存不触发命令行长度异常。
- **SC-007（多语言与明暗主题完整性）**：中英双语切换下无缺失键、无硬编码残余文案；浅色与深色主题下所有面板、Diff 增删色与弹窗均对比度清晰且遵循 DSH 视觉语言。
- **SC-008（质量与打包门禁通过）**：`packages/git-gui` 全部纯 Node 自封闭单元测试、类型检查、代码规范检查、生产构建、产物新鲜度与打包边界测试、以及四重隔离真机测试全部通过。

## Assumptions

- 宿主机环境已安装可用的本地 `git` CLI（建议 Git >= 2.25 以支持 `--pathspec-from-file=-` 与完整 worktree/porcelain v2 特性；低版本环境下在探测到能力缺失时优雅回退或给出明确版本提示）。
- 远程操作直接复用宿主机已配置的 SSH key 与 Git 凭据助手，以非交互模式运行，本插件不自建密码输入托管或凭据存储。
- 首版工作区面向 DSH 本地文件系统可见的本地 Git 仓库，不包含远程 SSH 执行宿主上的远端 Git 仓库。
- 首版不注册面向 Agent 模型的工具，也不自动调用 LLM 生成提交信息，保持纯粹可控的图形化 Git 体验。
