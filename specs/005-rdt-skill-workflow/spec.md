# Feature Specification: 实机测试 Skill 交付、复用与快速验证优化

**Feature Branch**: `feat/005-rdt-skill-workflow`

**Created**: 2027-01-02

**Status**: Draft

**Affected Packages**: `root`, `packages/practical-tool-bundle`, `packages/skill-folder`, `packages/better-mcp`, `packages/meta-tools`, `packages/lark-bridge`, `packages/template`

**Input**: User description: "修改下实机测试skill 先同步最新的main 查看下spec2&3.对于spec2 应当主动提供一个用于验证的会话 测试用例留下来的会话也行。对于spec3无法用会话反映 应当主动提供sleep 15s的命令 让我中途中断进行验证。另外 我还注意到模型每次都重新启动gui 要强调“复用gui”"热更新"。另外现在实机测试时间有点长 其他都比较快 主要是browser-test 看能不能通过实现构造用例的方式进行测试 或者需要快速验证某些内容时跳过。"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 人工审查交付即用验证会话与实时交互指令 (Priority: P1)

用户收到实机测试通过并保留运行的隔离 GUI 后，能直接按交付说明验证本次改动。涉及可由历史会话展示的功能时，侧栏中已存在可直接点开验证的会话。涉及中途中断等过程态交互的功能时，交付说明直接给出 15 秒等待命令与操作步骤，用户复制发送即可中途停止并验证。

**Why this priority**: 交付隔离 GUI 的核心目的是让用户低成本完成人工验收，缺少对应验证会话或实时触发指令会迫使用户自行查代码构造测试条件。

**Independent Test**: `[Unit: Function I/O]` 校验构造用例脚本对内联指令与会话保留参数的处理；`[Real-Device: DSH]` 对静态会话型功能与过程态交互型功能核对交付物与 GUI 实际可操作性。

**Acceptance Scenarios**:

1. **Given** 本次改动属于可通过会话内容直接验证的功能（如目录链接打开重定向），**When** 实机测试完成并交付隔离 GUI，**Then** 隔离 GUI 侧栏中保留至少一个对应本次改动的验证会话，交付报告标明会话标识与点击验证步骤。
2. **Given** 全量浏览器套件包含会清理历史会话的用例（如 `B10`、`E12`），**When** 需要向用户交付特定功能的验证会话，**Then** 交付前通过跳过清会话用例或补建验证会话的方式确保目标验证会话留在侧栏。
3. **Given** 本次改动依赖实时过程态交互（如运行中手动中止后点击继续按钮），**When** 实机测试完成并交付隔离 GUI，**Then** 交付报告主动提供与当前会话 shell 匹配的 15 秒等待内联命令（如 `MOCK_TOOL:pwsh {"command":"Start-Sleep -Seconds 15"}` 或 `MOCK_TOOL:bash {"command":"sleep 15"}`）及中断验证步骤。

---

### User Story 2 - 迭代中强制复用运行中 GUI 与热更新 (Priority: P1)

开发者与模型在同一需求的多轮实机验证中修改插件源码后，保持原有隔离环境与运行中 GUI 不退出，仅通过构建产物触发热更新并继续验证。用户浏览器已打开的 `guiUrl` 持续有效，不因重复重启浪费启动时间或导致访问令牌失效。

**Why this priority**: 重复重建环境与重启 GUI 既拖慢迭代节奏，又会不断更换端口和 token，打断用户审查体验。

**Independent Test**: `[Unit: Function I/O]` 确认既有 GUI 复用判定逻辑覆盖常见场景；检查 `SKILL.md` 与 `references/` 中对复用 GUI、热更新与必须重启边界的明确约束。

**Acceptance Scenarios**:

1. **Given** 隔离 GUI 已在当前 `<PROFILE>` 健康运行且只修改了插件源码、前端样式或字典，**When** 模型按 skill 执行下一轮验证，**Then** 模型直接执行插件构建触发 HMR 热更新并复用原 `<PROFILE>` 与 `guiUrl`，不执行 `setup-env.ts`、`gui-down.ts` 或 `gui-up.ts --restart`。
2. **Given** 修改了 `mock-provider.ts`、`mock-directive.ts`、`env-config.ts`、环境变量或宿主进程已异常退出，**When** 模型按 skill 决定是否重启 GUI，**Then** 模型仅在这些明确边界内执行 `gui-up.ts --profile <PROFILE> --restart` 并在交付时更新 `guiUrl`。

---

### User Story 3 - 快速定向执行或跳过 `browser-test` 用例 (Priority: P1)

需要快速验证单点改动或跳过慢速回归用例时，执行 `browser-test.ts`（及 `run-test.ts`）可列出用例清单、按编号或关键字筛选执行目标用例，或跳过指定用例，数秒内完成目标浏览器验证。

**Why this priority**: `browser-test` 是实机测试的主要耗时来源，尤其是 `practical-tool-bundle` 包含 38 条串行用例，每次小改动全量执行成本过高。

**Independent Test**: `[Unit: Function I/O]` 对用例筛选器解析、大小写与编号前缀匹配、`--only`/`--skip` 组合、无效空匹配报错及 `SKIP` 结果统计做纯函数单测；`[Real-Device: DSH]` 对目标包执行 `--list`、`--only` 与 `--skip` 验证。

**Acceptance Scenarios**:

1. **Given** 任意插件包的 `browser-test.ts` 或 `run-test.ts`，**When** 传入 `--list`，**Then** 输出全部用例编号与名称并直接退出，不启动浏览器或宿主运行时。
2. **Given** 需要只验证部分浏览器用例（如 `--only C9,C4` 或 `--only E17`），**When** 执行 `browser-test.ts --profile <PROFILE> --only C9,C4`，**Then** 仅执行匹配用例，其余用例标记为 `SKIP` 且不导致非零退出码。
3. **Given** 需要跳过清理会话或高耗时压测用例（如 `--skip B10,E12`），**When** 执行 `browser-test.ts --profile <PROFILE> --skip B10,E12`，**Then** 匹配用例被跳过并记录为 `SKIP`，其余用例正常执行。
4. **Given** 筛选条件未匹配到任何用例，**When** 执行 `browser-test.ts` 或 `run-test.ts`，**Then** 明确报错并以非零退出码退出，避免静默全跳造成假通过。

---

### User Story 4 - 轻量构造浏览器验证用例与演示会话 (Priority: P2)

当需要快速验证新场景、按需构造特定状态或向运行中的隔离 GUI 注入人工审查会话时，可通过共享构造用例脚本复用当前 GUI，以声明式步骤发送消息、执行基础页面断言、可选截图并保留会话，无需改动或重跑完整回归套件。

**Why this priority**: 兼顾快速临时验证与人工审查会话制备，把构造验证会话与快速单点测试统一到同一轻量入口。

**Independent Test**: `[Unit: Function I/O]` 校验构造用例规格解析、非法输入拒绝与内联消息构造；`[Real-Device: DSH]` 复用运行中 GUI 构造目录链接或自定义对话验证会话并确认会话保留在侧栏。

**Acceptance Scenarios**:

1. **Given** 隔离 GUI 正在运行，**When** 执行构造用例脚本并传入预设、消息列表（支持 `MOCK_TEXT:` / `MOCK_TOOL:` / `MOCK_ERROR:` / `MOCK_STEP`）及期望文本或选择器断言，**Then** 脚本复用运行中 GUI 新建会话、依次发送消息、执行断言并输出结果 JSON。
2. **Given** 构造用例脚本用于制备人工审查会话，**When** 执行完成且未指定清理，**Then** 生成的会话保留在隔离 GUI 侧栏中，输出会话标题或侧栏标识供交付说明直接引用。
3. **Given** 构造用例规格缺少必要字段或包含非法 JSON，**When** 调用构造用例脚本，**Then** 在启动浏览器前校验失败并输出明确错误。

---

### Edge Cases

- `--only` 与 `--skip` 同时传入时，先按 `--only` 筛选目标集合，再按 `--skip` 排除匹配项；结果为空时以非零退出码报错。
- 筛选参数支持用例编号精确匹配（如 `C9` 不误匹配 `C90`）、编号范围以外的普通关键字子串匹配，以及逗号分隔或多次传参。
- `packages/practical-tool-bundle/rdt/browser-test.ts` 中存在前置状态依赖的用例（如 `C6`、`C7`、`C8` 依赖文件侧栏、`E12` 依赖外部参考仓库夹具、`B10` 依赖存在可清理空闲会话）在通过 `--only` 单跑时自动补齐必要前置条件，不因跳过前序用例而误报失败。
- `C4` 控制台零报错断言在定向执行模式下仍可与任意目标用例组合执行，验证本轮执行期间零报错。
- 构造用例脚本未找到有效 `guiUrl` 或 GUI 不可达时，立即报错提示先执行 `gui-up.ts`，不隐式重建环境。
- 用户在 Windows `pwsh` 与 Git Bash / POSIX `bash` 预设下的等待命令语法不同，交付说明按目标会话实际可用 shell 工具提供对应 15 秒等待命令。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `real-device-test` skill MUST 在显著位置规定「复用 GUI 与热更新」硬约束，明确常规源码改动仅构建热更新并复用既有 `<PROFILE>` 与 `guiUrl`，禁止无故重跑 `setup-env.ts`、`gui-down.ts` 或 `gui-up.ts --restart`。
- **FR-002**: `real-device-test` skill MUST 提供改动类型与操作对照表，清晰区分走 HMR 热更新的场景与必须执行 `gui-up.ts --restart` 的边界条件。
- **FR-003**: `real-device-test` skill 与报告模板 MUST 规定面向人工审查的两类交付要求：可由会话直接验证的改动须保留或构造对应验证会话并标明操作路径；依赖过程态实时交互的改动须提供可直接粘贴的 `MOCK_*` 触发指令，其中需要中途手动中断的场景须提供匹配当前 shell 的 15 秒等待命令（`Start-Sleep -Seconds 15` / `sleep 15`）及中断后验证步骤。
- **FR-004**: 真机测试共享基础库 MUST 提供统一的用例筛选与列表解析纯逻辑，支持 `--list`、`--only <pattern>`、`--skip <pattern>`，支持按用例编号精确匹配与关键字子串匹配，支持逗号分隔及重复传参，并在匹配集合为空时显式报错。
- **FR-005**: 全仓 6 个插件包的 `rdt/browser-test.ts` 与共享 `createRdtTestRunner` / `launchBrowserSession` MUST 支持 `--list`、`--only` 与 `--skip`，将未执行的用例记录为 `SKIP`，输出准确的 `pass`/`fail`/`skip` 计数，并在仅存在 `PASS` 与 `SKIP` 时返回退出码 0。
- **FR-006**: `packages/practical-tool-bundle/rdt/browser-test.ts` MUST 使具有前置状态依赖的用例在 `--only` 定向单跑时具备自足前置初始化（包括文件树面板、外部参考仓库夹具与可清理会话），且在跳过 `B10`/`E12` 时不清理前序验证会话。
- **FR-007**: 真机测试基础脚本 MUST 提供轻量构造用例脚本（如 `browser-case.ts`），支持复用运行中隔离 GUI 按命令行参数或 JSON 规格文件构造会话、发送一或多轮消息（含全部 `MOCK_*` 内联指令）、校验可见文本或选择器与控制台零报错、按需截图，并默认保留会话供人工审查。
- **FR-008**: `real-device-test` skill MUST 明确「快速定向验证」与「全量回归验证」的使用策略，指导在迭代调试与单点验证时优先使用 `--only`/`--skip` 或构造用例脚本缩短耗时，在涉及宽影响面或最终收口时按需执行全量回归。
- **FR-009**: 新增的筛选纯逻辑与构造用例规格解析逻辑 MUST 具备根级单元测试覆盖正常路径与边界条件，并全仓通过 `pnpm full-check`。

### Key Entities

- **CaseFilter（用例筛选器）**: 描述 `--only`、`--skip` 与 `--list` 规则，对用例标签执行编号解析与命中判定。
- **BrowserCaseSpec（构造浏览器用例规格）**: 描述单个轻量浏览器验证场景，包含预设、工作区选择、顺序消息回合、等待与断言规则、可选截图路径及会话保留策略。
- **ManualReviewGuide（人工审查交付指引）**: 交付报告中面向用户的验收区块，包含 `guiUrl`、验证会话标识或可粘贴交互命令、预期结果与清理命令。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 使用 `--only` 对 `packages/practical-tool-bundle` 执行单个目标浏览器用例（如 `C9` 或 `E17`）与 `C4` 时，跳过其余全部无关用例并以退出码 0 完成，耗时显著低于全量 38 条串行套件。
- **SC-002**: 全部 6 个插件包执行 `browser-test.ts --profile <PROFILE> --list`（或直接对包脚本传入 `--list`）均无需启动浏览器即输出完整用例清单。
- **SC-003**: 构造用例脚本可在复用运行中隔离 GUI、不改变 `guiPid` 与 `guiUrl` 的前提下，数秒内完成单场景对话构造、断言与会话留存。
- **SC-004**: `SKILL.md` 与 `references/cases.md` 完整覆盖复用 GUI、热更新边界、静态会话交付、过程态 15 秒等待中断命令交付、快速定向筛选与构造用例指引，且全部根级文档与逻辑单测通过。

## Assumptions

- 本次变更仅涉及 `.agents/skills/real-device-test/`、各包 `rdt/`、根 `tests/` 与必要文档更新，不改动公开插件包的运行时源码与发布产物，按宪章原则 III 不添加 `.changeset/*.md`。
- 15 秒中断等待默认通过既有 `MOCK_TOOL:pwsh` / `MOCK_TOOL:bash` 内联指令触发，无需在 `mock-provider` 新增专用网络或睡眠协议；若目标预设无 shell 工具，则由包专属 `mock-provider` 触发标记（如 `[RDT_WAIT_ABORT]`）补充。
- `run-test.ts` 若使用 `createRdtTestRunner` 则自然继承 `--list` / `--only` / `--skip` 能力；重点提速与自足改造聚焦于耗时最长的 `browser-test.ts`（特别是 `practical-tool-bundle`）。
- 报告与技能文档遵循仓库写作规范，只描述当前静态规则与用法，不写新旧对比或变更过程。
