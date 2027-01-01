# Research: 有消息会话的发送按钮改为继续按钮

## Repository Findings

- 宿主 `@deepseek-ai/dsh-client-ui-conversation` 的内置 `InputBar` 决定主按钮外观与行为：
  - 空闲、空草稿、普通会话且宿主 `conversationContinuation` 投影为失败序号时，主按钮显示三角并调用注入的 `retry(failureSeq)`。
  - 宿主投影 `conversationContinuation` 仅在允许列表错误码结束的 Turn 上返回失败序号；手动中止、正常完成与其它错误码返回 `null`，主按钮空闲时保持禁用箭头。
  - `retry` 通过输入框提交流程提交 `content: []`；宿主会记录空的 `user/message`，其 `source.kind` 为 `retry`，并在 Chat 中显示为继续请求回执。
  - 宿主 `Session.prompt(content, mode)` 是公开会话接口，可直接发送文本内容或空内容，失败会写入会话 `promptError` 并由输入框提示。
- 宿主会话事件窗口可通过 `ctx.sessions.binding(sessionId).eventSource` 订阅，包含 `user/message`、`assistant/message`、`assistant/attempt`、`turn/end` 等事件；`assistant/message` 的 `message.content` 是内容块数组，块类型含 `text`、`reasoning`、`tool-call` 等。
- 宿主 `conversation.composer.bar` 是单条目槽位，内置条目组件为 `InputBar`，渲染器把 owner props、注入 props 与标准 hooks 一起传给条目组件；现有本包 `src/client/extend-turn-fork.tsx` 已使用 `slots.entries`、`slots.subscribe` 与可逆 `component` 包装模式。
- 本包前端由根状态路由驱动按需分包：`src/row-status.ts` 与 `src/client/status.ts` 维护子能力开关键，`src/client/chunks` 常量与 `tsdown.config.ts` 的 `CLIENT_CHUNKS` 维护分包清单。
- 「体验优化」行配置贯穿 `src/experience-optimization/index.ts`、`src/client/experience-optimization.tsx`、`src/client/locales.ts`、`src/rows.ts` 与行配置面板测试；新增开关需要同步这些位置。
- 测试与交付约束来自 `.specify/constitution.md`：纯函数单测覆盖边界，前端 UI 变更需隔离真机测试，用户可见文案需同时提供中英文字典，公开包发布内容需新增 changeset，文档需同步 `packages/practical-tool-bundle/README.md`、`docs/how-it-works.md`、`docs/known-risks.md` 与 `rdt/cases.md`。
