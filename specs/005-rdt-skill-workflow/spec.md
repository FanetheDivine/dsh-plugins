# Feature Specification: 实机测试 Skill 交付、复用与后台测试优化

**Feature Branch**: `feat/005-rdt-skill-workflow`

**Created**: 2027-01-02

**Status**: Confirmed

**Affected Packages**: `root`, `packages/practical-tool-bundle`

**Input**: User description: "修改下实机测试skill 先同步最新的main 查看下spec2&3.对于spec2 应当主动提供一个用于验证的会话 测试用例留下来的会话也行。对于spec3无法用会话反映 应当主动提供sleep 15s的命令 让我中途中断进行验证。另外 我还注意到模型每次都重新启动gui 要强调“复用gui”"热更新"。另外现在实机测试时间有点长 其他都比较快 主要是browser-test 看能不能通过实现构造用例的方式进行测试 或者需要快速验证某些内容时跳过。" + 确认修订："1，2要修改现有的用例；修改 mock 不需要 restart GUI，只重启 mock model 即可；4 改为 browser-test 设置为后台任务并告知用户 url 等让用户可以直接上手测；去除包专属触发标记，始终以通用方式构造测试用例。"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 修改 Spec 2 现有用例并主动保留人工验证会话 (Priority: P1)

用户收到实机测试交付的隔离 GUI 后，侧栏中已存在可直接点开验证 Spec 2 目录/文件链接打开重定向的会话，不再被后续清理会话用例删除；对应测试用例 `C9` 改用通用内联指令构造，不依赖包专属触发标记。

**Why this priority**: Spec 2 的行为可以通过历史会话中的链接点击直接验证，保留测试用例生成的验证会话让用户打开 GUI 即可一键验收。

**Independent Test**: `[Real-Device: DSH]` 运行 `packages/practical-tool-bundle/rdt/browser-test.ts`，验证 `C9` 使用 `MOCK_TEXT:` 通过全部断言且测试结束后 `C9` 会话仍保留在 GUI 侧栏及测试报告中。

**Acceptance Scenarios**:

1. **Given** `packages/practical-tool-bundle/rdt/browser-test.ts` 的 `C9` 用例，**When** 执行 `C9`，**Then** 通过通用 `MOCK_TEXT:[<路径>](<路径>)` 指令输出目录与文件链接，不再读取 `dir-link.json` 或使用 `[RDT_DIR_LINK:*]` 触发标记。
2. **Given** 全量 `browser-test.ts` 包含 `B10`（清理空闲会话）与 `E12`（搜索展示会话），**When** 全量执行结束，**Then** `C9` 生成的目录与文件链接验证会话仍保留在隔离 GUI 侧栏中，并在 `report.md` 标明侧栏条目与点击验证步骤。
3. **Given** `real-device-test` skill 的人工审查规范，**When** 改动属于可通过历史会话直接验证的类型，**Then** 交付说明 MUST 主动提供该验证会话的位置与验证步骤。

---

### User Story 2 - 修改 Spec 3 现有用例并提供 15 秒中断验证命令，统一通用内联指令构造 (Priority: P1)

用户需要验证 Spec 3 手动中止运行中回合后再点击继续按钮时，交付说明直接给出可复制到 GUI 输入框的 15 秒等待命令与中断验证步骤；现有 `E17` 用例同步改用通用内联指令（含 15 秒等待命令与 `MOCK_STEP` + `MOCK_ERROR:`），彻底去除包专属触发标记。

**Why this priority**: 过程态交互无法靠静态历史会话体现，统一使用通用 `MOCK_*` 内联指令既让自动化用例与人工测试方式完全一致，又避免在各包 `mock-provider.ts` 中堆积特化触发标记。

**Independent Test**: `[Real-Device: DSH]` 运行 `packages/practical-tool-bundle/rdt/browser-test.ts` 验证 `E17` 全部断言通过；检查 `packages/practical-tool-bundle/rdt/mock-provider.ts` 不再包含 `[RDT_DIR_LINK]` 与 `[RDT_WAIT_ABORT]`。

**Acceptance Scenarios**:

1. **Given** `packages/practical-tool-bundle/rdt/browser-test.ts` 的 `E17` 用例，**When** 测试手动中止场景，**Then** 通过通用内联命令 `MOCK_TOOL:pwsh {"command":"Start-Sleep -Seconds 15"}`（POSIX 为 `MOCK_TOOL:bash {"command":"sleep 15"}`）启动 15 秒等待并在运行期间点击「停止生成」，再断言继续按钮触发空继续请求。
2. **Given** `E17` 的报错继续场景，**When** 执行该场景，**Then** 通过通用 `MOCK_STEP` 组合 `MOCK_TOOL:read` 与 `MOCK_ERROR:` 构造，不再依赖 `[RDT_FORCE_TURN_ERROR]` 或 `[RDT_WAIT_ABORT]`。
3. **Given** `real-device-test` skill 规范，**When** 新增或修改真机测试用例，**Then** 始终通过通用内联指令（`MOCK_TEXT:`、`MOCK_TOOL:`、`MOCK_ERROR:`、`MOCK_STEP`）构造用例，不再新增包专属触发标记。
4. **Given** 改动涉及无法仅靠静态会话反映的实时中断或过程态交互，**When** 交付隔离 GUI 供人工审查，**Then** 交付说明 MUST 主动提供匹配当前会话 shell 的 15 秒等待命令及中途停止后的验证步骤。

---

### User Story 3 - 强制复用 GUI、代码热更新与 mock 模型独立热重载 (Priority: P1)

模型在实机测试迭代中始终复用运行中的隔离 GUI 与原有 `guiUrl`。插件源码修改通过构建走 HMR 热更新；mock 模型文件修改通过专用同步脚本触发 Cordis HMR 仅热重载 `rdt-mock` 插件（只重启 mock model），不重启 GUI 进程。

**Why this priority**: 彻底消除不必要地重建环境与重启 GUI，既节省启动耗时，又保证用户已打开的 GUI 页面与 token 持续可用。

**Independent Test**: `[Unit: Function I/O]` 校验 `rdt-mock` 目录路径、同步改写逻辑与 `cordis.patch.yml` 的 `hmr` 根配置；`[Real-Device: DSH]` 在隔离 GUI 运行期间修改并同步 mock 文件，确认 GUI 进程号不变且新 mock 行为即时生效。

**Acceptance Scenarios**:

1. **Given** 隔离环境由 `setup-env.ts` 搭建，**When** 生成 `cordis.patch.yml`，**Then** `rdt-mock` 指向 `<profileDir>/rdt-mock/mock-provider.ts` 且 `<profileDir>/rdt-mock` 自动列入 `hmr.config.root`。
2. **Given** 隔离 GUI 正在运行且修改了 `mock-provider.ts` 或 `mock-directive.ts`，**When** 运行 `sync-mock.ts --profile <PROFILE>`，**Then** 同步最新文件到 `<profileDir>/rdt-mock/` 并触发宿主 HMR 仅热重载 `rdt-mock` 插件，GUI 进程号、端口、token 与 `guiUrl` 均保持不变。
3. **Given** 隔离 GUI 正在运行且修改了插件源码、前端组件、样式或字典，**When** 模型按 `SKILL.md` 执行迭代验证，**Then** 只执行 `pnpm --filter <pkg-name> build`（或持续运行 `dev`）走 HMR 热更新，不执行 `setup-env.ts`、`gui-down.ts` 或 `gui-up.ts --restart`。
4. **Given** 仅在 GUI 进程级启动环境变量（`extraEnv`）变化、宿主版本切换或 GUI 进程崩溃不可达时，**When** 模型查阅 `SKILL.md` 边界对照表，**Then** 仅在上述进程级场景才使用 `gui-up.ts --profile <PROFILE> --restart`。

---

### User Story 4 - `browser-test` 后台运行并立即告知用户 GUI URL 等信息 (Priority: P1)

隔离 GUI 启动就绪后，将耗时较长的 `browser-test.ts` 作为后台任务启动，并立即向用户告知 `guiUrl`、`<PROFILE>` / `<STATE_FILE>`、对应验证会话或 15 秒等待中断命令与清理命令，让用户无需等待全量浏览器测试结束即可直接上手实测。

**Why this priority**: 实机测试中环境搭建、后端测试与 GUI 启动都很快，唯有 `browser-test` 耗时长；后台运行并先行交付访问信息能消除用户的空等时间。

**Independent Test**: 检查 `SKILL.md` 与 `references/cases.md` 阶段 3 流程及报告模板，确认明确要求将 `browser-test.ts` 作为后台任务运行并立即向用户交付访问 URL 与验证指引。

**Acceptance Scenarios**:

1. **Given** 阶段 1 与阶段 2 完成且 `gui-up.ts` 已启动或复用隔离 GUI，**When** 进入阶段 3，**Then** 先将 `browser-test.ts` 启动为后台任务，并立即向用户提供 `guiUrl`、`<PROFILE>` / `<STATE_FILE>`、验证会话或 15 秒等待中断命令、清理命令及后台任务运行提示。
2. **Given** 后台 `browser-test.ts` 执行结束，**When** 收集到结果，**Then** 向用户汇总通过/失败结论；若有失败项，通过热更新修复并复用同一隔离 GUI 重跑，不重启 GUI。

---

### Edge Cases

- `sync-mock.ts` 同步到 `<profileDir>/rdt-mock/` 时，若源 `mock-provider.ts` 包含 `'../../../.agents/skills/real-device-test/scripts/mock-directive.ts'` 相对导入，必须自动改写为 `'./mock-directive.ts'` 以确保隔离目录内解析正确。
- 旧状态文件缺少 `mockProviderSrc` / `mockDirectiveSrc` 字段时，`sync-mock.ts` 自动按目标包 `rdt/env-config.ts` 或默认基础脚本解析源文件并完成同步。
- Windows 默认工作区预设与 Git Bash / POSIX 预设的 shell 工具不同，15 秒等待命令按可用 shell 对应为 `MOCK_TOOL:pwsh {"command":"Start-Sleep -Seconds 15"}` 或 `MOCK_TOOL:bash {"command":"sleep 15"}`。
- `C9` 在 `B10` 与 `E12` 之后执行，既不干扰 `B10` 对前序空闲会话的清理验证，也不会被 `E12` 清理其余会话的逻辑误删，且与 `E12` 一同保留在侧栏和报告中。
- `C4`（控制台零报错）保持在全部界面用例结束后执行，覆盖 `C9`、`E17`、`B10` 与 `E12` 产生的全部控制台日志。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `packages/practical-tool-bundle/rdt/browser-test.ts` 的 `C9` MUST 改用通用内联指令 `MOCK_TEXT:[<路径>](<路径>)` 构造目录与文件链接，移至 `B10` 与 `E12` 之后执行以保留验证会话在侧栏，并在 `report.md` 登记该会话标识与点击验证步骤。
- **FR-002**: `packages/practical-tool-bundle/rdt/browser-test.ts` 的 `E17` MUST 改用通用内联指令构造全部场景，包括使用 15 秒等待命令（Windows 为 `MOCK_TOOL:pwsh {"command":"Start-Sleep -Seconds 15"}`，POSIX 为 `MOCK_TOOL:bash {"command":"sleep 15"}`）进行手动中止验证，以及使用 `MOCK_STEP` + `MOCK_TOOL:read` + `MOCK_ERROR:` 进行报错继续验证，并在 `report.md` 记录可直接复制的 15 秒中断命令。
- **FR-003**: `packages/practical-tool-bundle/rdt/mock-provider.ts` 与 `packages/practical-tool-bundle/rdt/cases.md` MUST 移除 `[RDT_DIR_LINK]`（及 `dir-link.json`）与 `[RDT_WAIT_ABORT]` 包专属触发标记并同步更新用例文档。
- **FR-004**: `.agents/skills/real-device-test/scripts/plugin-ops.ts` 与 `setup-env.ts` MUST 将 mock 文件写入 `<profileDir>/rdt-mock/` 并自动将该目录加入 `cordis.patch.yml` 的 `hmr.config.root`，同时在 `rdt-state.json` 记录 mock 源文件路径。
- **FR-005**: `.agents/skills/real-device-test/scripts/sync-mock.ts` MUST 提供独立 CLI（含 `#!/usr/bin/env node`、LF、`100755`、`-h`/`--help`），按 `--profile` / `--state` 将最新 `mock-provider.ts` 与 `mock-directive.ts` 同步到 `<profileDir>/rdt-mock/`，触发 Cordis HMR 仅热重载 `rdt-mock` 插件而不重启 GUI。
- **FR-006**: `.agents/skills/real-device-test/SKILL.md` MUST 置顶「复用 GUI 与热更新」硬约束及操作对照表，明确：插件代码走 `build`/`dev` 热更新、mock 模型走 `sync-mock.ts` 仅重载 `rdt-mock`、`cordis.patch.yml` 走宿主 `watchConfig` 热重组合；仅进程级环境变量变化、宿主版本变化或进程异常退出时才执行 `gui-up.ts --restart`。
- **FR-007**: `.agents/skills/real-device-test/SKILL.md` 与 `references/cases.md` MUST 明确规定始终使用通用内联指令构造测试用例（不再引入包专属触发标记），并规范两类人工审查交付要求：静态会话可验证项主动提供保留会话与步骤，过程态中断交互项主动提供匹配 shell 的 15 秒等待命令与步骤。
- **FR-008**: `.agents/skills/real-device-test/SKILL.md` 阶段 3 MUST 要求将 `browser-test.ts` 作为后台任务启动，并立即向用户告知 `guiUrl`、`<PROFILE>` / `<STATE_FILE>`、验证会话或 15 秒中断命令、清理命令与后台任务状态，让用户可直接上手测。
- **FR-009**: `tests/rdt-isolation.test.ts` MUST 补充覆盖 `rdt-mock` 路径解析、mock 文件同步改写及 `cordis.patch.yml` 中 `hmr.config.root` 包含 `rdt-mock` 的单元测试，且全仓通过 `pnpm full-check`。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `packages/practical-tool-bundle/rdt/browser-test.ts` 在真实隔离 DSH 宿主上运行全量通过，`C9` 与 `E17` 零包专属触发标记，结束后 GUI 侧栏保留 `C9` 目录/文件链接验证会话且 `report.md` 同时列出 `C9` 验证会话与 `E17` 的 15 秒中断命令。
- **SC-002**: 在隔离 GUI 运行期间执行 `sync-mock.ts --profile <PROFILE>` 触发 `rdt-mock` 热重载后，GUI 进程号、端口与 `guiUrl` 保持不变，且更新后的 mock 逻辑立即生效。
- **SC-003**: `SKILL.md`、`references/cases.md` 与 `references/pitfalls.md` 完整反映复用 GUI、代码热更新、mock 独立热重载、后台运行 `browser-test` 立即交付 URL、通用内联构造与两类人工审查交付规范。
- **SC-004**: `pnpm full-check`（含根级单测、文档链接守护、脚本类型检查与全包检查）全部通过。

## Assumptions

- 本次变更仅涉及 `.agents/skills/real-device-test/`、`packages/practical-tool-bundle/rdt/` 与根 `tests/`，不修改公开插件包发布内容，按宪章原则 III 不新增 `.changeset/*.md`。
- 其他存量历史回归用例（如 `E9` 压测步放行同步、`E14` 并行探针）暂保持既有工作状态，本次重点按确认范围修改 Spec 2（`C9`）与 Spec 3（`E17`）现有用例并在 skill 中确立新用例统一使用通用内联指令的原则。
- 15 秒等待命令在 Windows `pwsh` 下为 `MOCK_TOOL:pwsh {"command":"Start-Sleep -Seconds 15"}`，在 POSIX / Bash 下为 `MOCK_TOOL:bash {"command":"sleep 15"}`。
