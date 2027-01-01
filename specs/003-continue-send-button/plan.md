# Implementation Plan: 有消息会话的发送按钮改为继续按钮

**Branch**: `feat/003-continue-send-button` | **Date**: 2027-01-02 | **Spec**: [spec.md](./spec.md)

## Summary

在「体验优化」行新增默认开启的 `continueSession` 开关，前端按需分包通过可逆包装宿主 `conversation.composer.bar` 槽位条目组件，复用宿主继续三角，并在点击时按事件窗口判定发送 `continue your work` 用户消息或提交空继续请求。宿主公开 `session.prompt` 只接受可继续报错会话的空请求，其它非 text 状态由本包宿主路由解析会话 Agent 并提交空 retry 用户消息。

## Technical Context

**Language/Version**: TypeScript (Node.js >= 24.9.0, pnpm 11 workspace)
**Affected Packages**: `packages/practical-tool-bundle`
**Primary Dependencies**: 宿主公开服务 `ctx.slots`、`ctx.sessions`、`sessionController.resolveAgent`、`@deepseek-ai/dsh-llm` 的 `createUserMessage`、`@deepseek-ai/cordis` 类型；现有前端 `react` 由宿主提供；不新增第三方依赖
**Build & Quality**: tsdown、Biome、TypeScript (`pnpm check` / `pnpm full-check`)
**Testing**: Vitest (`test:code` / `test:dist` / `test:root`) 与隔离真机测试 (`real-device-test --pkg practical-tool-bundle`)
**Target Platform**: DSH Web GUI Client (`dist/client.js` 与 `dist/client.continue-session.js`)
**Constraints**: 可逆槽位包装与完整停用还原；仅使用宿主公开接口；中英文字典键集一致；volatile 配置热切换；不改变宿主其它输入框状态

## Constitution Check

| Gate | Status | Notes |
| --- | --- | --- |
| Principle I (宿主依赖版本) | PASS | 不新增或变更宿主依赖版本 |
| Principle II (测试原则) | PASS | 纯函数单测覆盖事件判定与动作执行；槽位包装与还原单测；隔离真机验证 UI |
| Principle III (文档结构与规范) | PASS | 同步 README、how-it-works、known-risks、rdt/cases 与 changeset |
| Principle IV (质量门禁) | PASS | 运行包级 full-check 与构建新鲜度测试 |
| Principle V (公开引用与敏感信息) | PASS | 规格与文档仅使用仓库相对路径与包名 |
| Principle VI (前端 UI 与国际化) | PASS | 复用宿主继续三角与文案，新增开关文案同时提供 zh 与 en |
| Principle VII (脚本规范与输出克制) | PASS | 不新增脚本 |
| Principle VIII (工具变更性能与引用稳定) | PASS | 不涉及工具注册或影子包装 |
| Package `AGENTS.md` Constraints | PASS | 遵循实用工具包行结构与文档归属 |

## Project Structure

### Documentation (this feature)

```text
specs/003-continue-send-button/
├── spec.md
├── research.md
├── plan.md
├── quickstart.md
└── tasks.md
```

### Source Code (monorepo paths)

```text
packages/practical-tool-bundle/
├── src/client/continue-session.tsx       # 事件判定、继续动作与槽位包装前端分包
├── src/continue-session/index.ts         # 宿主继续路由：解析 Agent 并提交空 retry 用户消息
├── src/experience-optimization/index.ts  # continueSession 配置 schema、规范化与子插件编排
├── src/client/experience-optimization.tsx# 体验优化配置面板第八个开关
├── src/client/locales.ts                 # 开关标签、说明与摘要中英文字典
├── src/client/status.ts                  # 新按需分包加载映射
├── src/row-status.ts                     # 状态路由 continueSession 字段
├── src/rows.ts                           # RowName 联合类型
├── tsdown.config.ts                      # 新浏览器分包构建清单
├── tests/continue-session.test.ts        # 纯函数、继续请求与槽位包装单测
├── tests/continue-session-route.test.ts  # 宿主继续路由单测
├── tests/client-experience-optimization.test.ts
├── tests/experience-optimization.test.ts
├── tests/row-status.test.ts
├── tests/client-status.test.ts
├── README.md
├── docs/how-it-works.md
├── docs/known-risks.md
└── rdt/cases.md, rdt/browser-test.ts, rdt/mock-provider.ts
```

## Function Boundaries & Testability

- `[Unit: Function I/O]` `analyzeContinueState(entries)`：纯函数返回 `hasMessages` 与 `lastOutputIsText`，覆盖空窗口、注入消息、失败尝试、非 text 最后块、文本最后块与最新用户输入边界。
- `[Unit: Function I/O]` `performContinueAction(...)`：接收事件窗口、宿主 `retry` 与假会话 `prompt`，断言文本行动作发送 `continue your work`、真实失败序号调用宿主继续、合成状态调用宿主继续路由、在途防重。
- `[Unit: Function I/O]` `registerContinueSessionRoute(connection, resolveAgent)`：断言空闲有消息会话调用 `followup` 提交空 retry 用户消息，运行中、有待处理输入、会话缺失与非法请求返回对应错误。
- `[Unit: Function I/O]` `installComposerBarPatch(slots, wrapper, warn)`：假槽位注册表断言定位宿主条目、可逆包装、刷新槽位版本与还原原组件描述符。
- `[Unit: Function I/O]` 行配置与状态：沿用现有配置规范化、配置面板差异写入与状态路由单测补新字段断言。
- `[Real-Device: DSH]` 隔离宿主前端：验证实际 `conversation.composer.bar` 条目定位、三角显示、文本与非 text 继续动作、手动中止、完成后继续与开关热切换。
- 依赖归属：不新增运行时依赖；`react` 保持宿主 external；新分包只内联本包源码。

## Real-Device Verification Plan

- 必须执行隔离真机测试：`node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json` 后运行既有套件并核对新增用例。
- 在 `packages/practical-tool-bundle/rdt/cases.md` 新增继续按钮用例，覆盖正常完成、手动中止、报错、非 text 最后输出与开关关闭还原；同步更新 A3 能力计数与 E4 面板开关数断言。
- 如需专用触发标记，在 `packages/practical-tool-bundle/rdt/mock-provider.ts` 增加最小可控响应并写入用例文档。
- 实现后保留隔离 GUI 供用户验收。

## Complexity Tracking

无宪章违规项。
