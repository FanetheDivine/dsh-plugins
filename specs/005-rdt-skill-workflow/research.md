# Research: 实机测试 Skill 交付、复用与后台测试优化

## Repository Findings

- `.agents/skills/real-device-test/SKILL.md` 当前按阶段 0 到阶段 4 线性排列，仅在后半段简短提及 `gui-up.ts` 复用与 HMR 热更新。模型在多轮迭代中容易重复执行 `setup-env.ts`、`gui-down.ts` 或 `gui-up.ts --restart`，导致冷启动耗时与 `guiUrl` 令牌变化。
- `.agents/skills/real-device-test/references/cases.md` 的「人工审查」报告模板只包含 `guiUrl`、状态文件与清理命令，缺少面向本次改动的验证会话指引与实时交互触发指令。
- `specs/002-sidebar-dir-link/spec.md` 对应的现有浏览器用例为 `packages/practical-tool-bundle/rdt/browser-test.ts` 的 `C9`。当前 `C9` 使用包专属触发标记 `[RDT_DIR_LINK:dir]` / `[RDT_DIR_LINK:file]` 和临时文件 `dir-link.json`，且在全量套件末尾被 `B10`（清理空闲会话）与 `E12`（清理除搜索展示会话外的其余会话）清除，交付给用户的 GUI 侧栏中未保留 `C9` 验证会话。
- `specs/003-continue-send-button/spec.md` 对应的现有浏览器用例为 `packages/practical-tool-bundle/rdt/browser-test.ts` 的 `E17`。当前 `E17` 使用包专属触发标记 `[RDT_WAIT_ABORT]` 与 `[RDT_FORCE_TURN_ERROR]`。其中手动中止场景无法仅靠已完成的历史会话体现，需要用户在运行中回合里点击停止按钮后再验证继续按钮。
- `.agents/skills/real-device-test/scripts/mock-directive.ts` 已支持 `MOCK_TEXT:`、`MOCK_TOOL:`、`MOCK_ERROR:` 与 `MOCK_STEP`。`C9` 可直接用 `MOCK_TEXT:[<路径>](<路径>)` 构造，`E17` 可直接用 `MOCK_TEXT:`、`MOCK_TOOL:pwsh {"command":"Start-Sleep -Seconds 15"}`（POSIX 为 `MOCK_TOOL:bash {"command":"sleep 15"}`）与 `MOCK_STEP` + `MOCK_ERROR:` 构造，无需任何包专属触发标记。
- 检查隔离宿主 `@deepseek-ai/dsh-hmr` 与 `@deepseek-ai/dsh-llm` 实现确认：
  - `ctx.llm.registerAdapter(providers, adapter)` 通过 `ctx.effect` 注册清理逻辑，插件 fiber 重载时自动注销旧 `mock` 适配器并注册新适配器。
  - `@deepseek-ai/dsh-hmr` 监听 `hmr.config.root` 下的全部模块目录，默认忽略 `**/.*` 与 `**/node_modules`；同时通过 `watchConfig` 精确监听 `cordis.patch.yml` 并热重组合 profile。
  - 当前 `setup-env.ts` 将 `mock-provider.ts` 与 `mock-directive.ts` 复制到 `<profileDir>` 根目录且未纳入 `hmr.config.root`，导致修改 mock 后必须重启 GUI。
- `browser-test.ts`（特别是 `packages/practical-tool-bundle/rdt/browser-test.ts`，38 条串行用例）耗时较长，若同步阻塞等待其全部跑完才向用户提供 `guiUrl`，会显著拉长用户上手人工验证的等待时间。
- 根 `tsconfig.scripts.json` 覆盖 `.agents/skills/*/scripts` 与 `packages/*/rdt`，根 `tests/rdt-isolation.test.ts` 覆盖真机隔离与配置生成纯逻辑单测。
- 依据 `.specify/constitution.md` 原则 III，本次仅改动 `.agents/`、`tests/` 与 `packages/practical-tool-bundle/rdt/`，不涉及公开插件包发布产物，禁止添加 `.changeset/*.md`。

## Technical Decisions

### Decision 1: 将 `rdt-mock` 纳入独立子目录并由 Cordis HMR 单独热重载

- **Decision**: 将复制到隔离 profile 的 `mock-provider.ts` 与 `mock-directive.ts` 放入 `<profileDir>/rdt-mock/`，将该目录自动加入 `cordis.patch.yml` 的 `hmr.config.root`，并新增 `sync-mock.ts` 将仓库最新 mock 文件同步到 `<profileDir>/rdt-mock/`。
- **Rationale**: `<profileDir>/rdt-mock/` 不包含点目录（避开 HMR 默认 `**/.*` 忽略规则），也不包含 `test-sessions/`、`requests.jsonl`、`shots/` 等高频写入文件，既避免无关文件触发重重载，又让 `@deepseek-ai/dsh-hmr` 在文件更新时仅重载 `rdt-mock` 插件（只重启 mock model），保持 GUI 进程 PID、端口、token 与 `guiUrl` 全程不变。
- **Alternatives considered**:
  - 直接把仓库 `.agents/skills/real-device-test/scripts/` 加入 `hmr.config.root`：路径位于 `.agents` 点目录下，受 HMR 默认 `**/.*` 规则屏蔽，且包内自定义 mock 需改写相对导入。
  - 修改 mock 后继续用 `gui-up.ts --restart` 重启整个 GUI：不必要地中断用户浏览器会话并刷新 `guiUrl` token。

### Decision 2: 现有 `C9` 与 `E17` 彻底改用通用内联指令构造并保留 `C9` 验证会话

- **Decision**: 修改 `packages/practical-tool-bundle/rdt/browser-test.ts`：
  - 将 `C9` 移至 `B10` 与 `E12` 之后执行，改用 `MOCK_TEXT:[<路径>](<路径>)` 发送目录与文件链接，保留 `C9` 会话在侧栏并在 `report.md` 登记其侧栏条目。
  - 将 `E17` 的中止与报错场景改用 `MOCK_TOOL:pwsh {"command":"Start-Sleep -Seconds 15"}`（POSIX 为 `MOCK_TOOL:bash {"command":"sleep 15"}`）与 `MOCK_STEP` + `MOCK_ERROR:` 构造，并在 `report.md` 输出可直接复制执行的 15 秒等待命令。
  - 从 `packages/practical-tool-bundle/rdt/mock-provider.ts` 与 `cases.md` 移除 `[RDT_DIR_LINK]` 与 `[RDT_WAIT_ABORT]` 包专属触发标记。
- **Rationale**: 完全去除包专属触发标记，使测试构造方式与人工审查方式保持一致；`C9` 放在 `B10`/`E12` 之后无需额外置顶操作即可与 `E12` 共同保留在侧栏供人工直接点击验证。
- **Alternatives considered**:
  - 保留 `[RDT_DIR_LINK]` 与 `[RDT_WAIT_ABORT]` 作为兼容兜底：违背「始终以通用方式构造测试用例」原则，增加维护噪声。
  - 在 `C9` 中通过 UI 置顶会话以躲避 `B10`：增加脆弱的置顶菜单 DOM 依赖，不如调整执行顺序直观稳定。

### Decision 3: `browser-test.ts` 作为后台任务运行并先行交付 GUI 信息

- **Decision**: 在 `SKILL.md` 阶段 3 规定：先通过 `gui-up.ts --profile <PROFILE>` 启动或复用隔离 GUI，随即把 `browser-test.ts` 启动为后台任务，并立刻向用户提供 `guiUrl`、`<PROFILE>` / `<STATE_FILE>`、对应验证会话或 15 秒中断命令、清理命令与后台任务状态，让用户立即上手人工实测；后台任务结束后再同步汇报自动化结果。
- **Rationale**: `setup-env.ts`、`run-test.ts` 与 `gui-up.ts` 均较快，耗时主要集中在 `browser-test.ts`；将 `browser-test.ts` 后台化后用户无需干等数分钟即可开始人工验证，自动化回归在后台并行完成。
- **Alternatives considered**:
  - 仅通过裁剪用例或跳过 `browser-test` 缩短等待：牺牲回归覆盖度，不如后台并行执行既不阻塞用户又保留完整自动化覆盖。
