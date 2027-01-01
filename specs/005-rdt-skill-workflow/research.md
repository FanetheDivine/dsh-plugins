# Research: 实机测试 Skill 交付、复用与快速验证优化

## Repository Findings

- `.agents/skills/real-device-test/SKILL.md` 当前按阶段 0 到阶段 4 线性排列，仅在阶段 3 末尾与「迭代与排障」小节简短提及 `gui-up.ts` 复用与 HMR 热更新。模型按顺序执行或迭代修复时容易重复调用 `setup-env.ts`、`gui-down.ts` 或 `gui-up.ts --restart`，导致重复冷启动与 `guiUrl` 令牌变化。
- `.agents/skills/real-device-test/references/cases.md` 的「人工审查」报告模板只包含 `guiUrl`、状态文件与清理命令，缺少面向上下文改动的验证会话说明与实时交互验证指令规范。
- `specs/002-sidebar-dir-link/spec.md` 验证对话区本地目录与文件 Markdown 链接点击行为。对应真机用例为 `packages/practical-tool-bundle/rdt/browser-test.ts` 的 `C9`。全量 `browser-test.ts` 在末尾依次执行 `B10`（清理空闲非保护会话）与 `E12`（清理除搜索展示会话外的其余会话），导致交付给用户的 GUI 侧栏中不再保留 `C9` 验证会话。
- `specs/003-continue-send-button/spec.md` 验证有消息空闲会话的继续三角按钮，涵盖正常完成、手动中止与报错三种结束态。其中手动中止场景无法仅靠已完成的历史会话体现，需要用户在运行中的回合里点击停止按钮后再验证继续按钮。
- `.agents/skills/real-device-test/scripts/mock-directive.ts` 与 `packages/practical-tool-bundle/rdt/mock-provider.ts` 已支持内联指令 `MOCK_TEXT:`、`MOCK_TOOL:`、`MOCK_ERROR:` 与 `MOCK_STEP`。用户在隔离 GUI 对话框发送 `MOCK_TOOL:pwsh {"command":"Start-Sleep -Seconds 15"}` 或 `MOCK_TOOL:bash {"command":"sleep 15"}` 即可触发 15 秒真实工具运行态，供手动中断验证。
- `.agents/skills/real-device-test/scripts/browser-test.ts` 与 `run-test.ts` 将除分发定位外的全部参数透传给各包 `packages/<pkg>/rdt/browser-test.ts` 与 `run-test.ts`。
- 当前 6 个插件包的浏览器脚本实现分为两类：
  - 使用共享 `parseRdtCliArgs` 与 `launchBrowserSession`：`packages/better-mcp/rdt/browser-test.ts`、`packages/meta-tools/rdt/browser-test.ts`、`packages/template/rdt/browser-test.ts`。
  - 自行解析参数与定义 `check`：`packages/practical-tool-bundle/rdt/browser-test.ts`（3810 行，38 条串行用例）、`packages/skill-folder/rdt/browser-test.ts`（996 行）、`packages/lark-bridge/rdt/browser-test.ts`（343 行）。
- 当前 `parseRdtCliArgs` 与 `createRdtTestRunner` 均不支持用例筛选、跳过或列出用例，运行 `browser-test.ts` 只能串行跑完全部用例，是实机测试耗时的主要瓶颈。
- `packages/practical-tool-bundle/rdt/browser-test.ts` 存在少量跨用例状态依赖：`C6`、`C7`、`C8` 依赖文件侧栏打开态，`E12` 依赖 `E10` 创建的外部参考仓库 `external-repo`，`B10` 依赖存在未置顶空闲会话，`C4` 统计截至执行时的控制台错误数。
- 根 `tsconfig.scripts.json` 覆盖 `.agents/skills/*/scripts` 与 `packages/*/rdt`，根 `tests/rdt-isolation.test.ts` 与 `tests/rdt-mock-directive.test.ts` 覆盖真机脚本纯逻辑单测。
- 依据 `.specify/constitution.md` 原则 III，仅修改 `.agents/`、`tests/`、根 `docs/` 与各包 `rdt/` 不涉及公开插件发布产物，禁止添加 `.changeset/*.md`。
