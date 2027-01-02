# Implementation Plan: 继续会话后自动滚动到对话底部

**Branch**: `fix/011-continue-auto-scroll` | **Date**: 2027-01-02 | **Spec**: [spec.md](./spec.md)

## Summary

文本继续路径改用宿主公开 `SessionFace.beginSubmission` 注册本地提交回执并携带 `requestId` 调用 `prompt`，让宿主聊天视图按本人输入恢复底部跟随；空继续与宿主继续路径在继续请求提交后，通过当前会话输入框卡片定位 `[data-conversation-scroll]` 并滚动到物理底部。

## Technical Context

**Language/Version**: TypeScript (Node.js >= 24.9.0, pnpm 11 workspace)
**Affected Packages**: `packages/practical-tool-bundle`
**Primary Dependencies**: 宿主公开 `ctx.sessions.binding(sessionId).session.beginSubmission` 与 `session.prompt`；不新增第三方依赖
**Build & Quality**: tsdown、Biome、TypeScript (`pnpm check` / `pnpm full-check`)
**Testing**: Vitest (`test:code` / `test:dist` / `test:root`) 与隔离真机测试 (`real-device-test --pkg practical-tool-bundle`)
**Target Platform**: DSH Web GUI Client (`dist/client.continue-session.js`)
**Constraints**: 宿主未提供本地提交接口时退回直接 `prompt`；滚动辅助不依赖固定类名哈希；不改变继续按钮显示条件、消息内容、路由与错误提示；保持中英文字典与元数据不变

## Constitution Check

| Gate | Status | Notes |
| --- | --- | --- |
| Principle I (宿主依赖版本) | PASS | 不新增或变更宿主依赖版本 |
| Principle II (测试原则) | PASS | 单测覆盖本地提交回执、失败释放与滚动定位；隔离真机验证三类继续路径滚动 |
| Principle III (文档结构与规范) | PASS | 同步 README、how-it-works、known-risks、rdt/cases 与 changeset |
| Principle IV (质量门禁) | PASS | 运行包级 full-check 与构建产物测试 |
| Principle V (公开引用与敏感信息) | PASS | 规格与文档仅使用仓库相对路径与包名 |
| Principle VI (前端 UI 与国际化) | PASS | 不新增用户可见文案与界面控件 |
| Principle VII (脚本规范与输出克制) | PASS | 不新增脚本 |
| Principle VIII (工具变更性能与引用稳定) | PASS | 不涉及工具注册或影子包装 |
| Package `AGENTS.md` Constraints | PASS | 变更归属体验优化的快捷继续会话能力 |

## Project Structure

### Documentation (this feature)

```text
specs/011-continue-auto-scroll/
├── spec.md
├── research.md
├── plan.md
├── quickstart.md
└── tasks.md
```

### Source Code (monorepo paths)

```text
packages/practical-tool-bundle/
├── src/client/continue-session.tsx       # 本地提交回执、继续动作与对话滚动定位
├── tests/continue-session.test.ts        # 动作单测与滚动辅助单测
├── README.md                             # 继续能力说明
├── docs/how-it-works.md                  # 快捷继续会话机制
├── docs/known-risks.md                   # 宿主滚动容器依赖
└── rdt/cases.md, rdt/browser-test.ts     # E17 滚动断言
```

## Function Boundaries & Testability

- `[Unit: Function I/O]` `performContinueAction(...)`：假会话断言文本路径调用 `beginSubmission` 并携带 `requestId` 调用 `prompt`、失败时释放回执、返回结算结果；`beginSubmission` 缺失时直接调用 `prompt`；注入滚动回调断言各继续路径在提交成功后触发、失败或跳过时不触发。
- `[Unit: Function I/O]` 不编写假 DOM；DOM 滚动适配 `scrollConversationToBottom(sessionId)` 仅定位当前会话输入框卡片祖先 `[data-conversation-scroll]` 并写入最底偏移，由隔离真机验证。
- `[Real-Device: DSH]` 隔离宿主前端：在 E17 构造可滚动会话，上翻后分别点击文本继续、空继续与报错宿主继续三角，断言滚动容器落到底部并跟随新回复。
- 依赖归属：不新增依赖；仅使用宿主公开会话提交接口与已记录风险的对话滚动容器属性。

## Real-Device Verification Plan

- 必须执行隔离真机测试：`node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json` 后运行现有套件并核对 E17 新增滚动断言。
- 在 `packages/practical-tool-bundle/rdt/cases.md` 补充 E17 覆盖上翻后继续自动回到底部与底部跟随。
- 实现后保留隔离 GUI 供用户验收，并在交付说明提供文本、中止与报错继续的人工验证步骤。

## Complexity Tracking

无宪章违规项。
