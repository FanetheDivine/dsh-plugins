# Research: 继续会话后自动滚动到对话底部

## Repository Findings

- `packages/practical-tool-bundle/src/client/continue-session.tsx` 包装宿主 `conversation.composer.bar` 槽位条目，`performContinueAction` 在最后模型输出为文本时直接调用 `binding.session.prompt([{ type: 'text', text: 'continue' }], 'queue')`。
- 同一函数在非文本路径调用宿主 `retry` 或 `packages/practical-tool-bundle/src/continue-session/index.ts` 注册的 `/api/dsh-practical-tools/continue-session` 路由提交空 retry 用户消息。
- 宿主 `@deepseek-ai/dsh-client-ui-chat` 的 `useChatScroll` 把新输入判定为本人输入的条件为：最后一个聊天节点变为 `user`、本地提交标识 `submissionId` 变化或 steering 标识变化。只有本人输入不受当前阅读位置影响，其余内容增长仅在 `followingTail` 为真时跟随底部。
- 宿主 `@deepseek-ai/dsh-api-session-controller` 的 `SessionFace.beginSubmission` 注册本地提交回执，`prompt` 携带其 `requestId` 接受后，回执进入快照的 `latestLocalChat`，驱动 `submissionId` 变化。
- 宿主普通输入通过 `conversation.sendSession` 先调用 `beginSubmission` 再携带 `requestId` 调用 `prompt`，因此宿主发送消息时会自动回到底部。
- 继续插件的文本路径直接调用 `prompt`，未注册本地提交回执；空继续路由也不产生聊天节点和本地回执；宿主 `retry` 的空提交同样不产生本地回执。
- 在隔离真机环境复现：构造可滚动会话并滚动到顶部后点击继续三角，`continue` 用户消息已新增且回复完成，但对话滚动偏移保持 `0`，`followingTail` 为 `false`。
- 宿主对话滚动容器为聊天视图祖先元素 `[data-conversation-scroll]`，当前会话输入框卡片携带 `data-composer-session="<sessionId>"`；宿主滚动策略在容器滚动到物理底部时会重新进入底部跟随状态。
- 宿主未提供公开的「滚动到对话底部」服务接口，空继续路径与宿主继续路径需通过对话滚动容器完成定位。
- 本包文档 `packages/practical-tool-bundle/docs/known-risks.md` 的「快捷继续会话」已记录对宿主输入框槽位与服务契约的依赖，需要补充滚动容器依赖。
- 本包真机用例 `packages/practical-tool-bundle/rdt/cases.md` 的 E17 已覆盖继续三角三类路径，可扩展滚动断言。

## Technical Decisions

- 文本继续路径使用宿主公开的 `SessionFace.beginSubmission` 注册本地提交回执，并在 `prompt` 调用中传入 `requestId`；接口缺失时退回直接 `prompt`。
- 空继续路径与宿主继续路径在请求成功提交后，通过当前会话输入框卡片定位 `[data-conversation-scroll]` 并滚动到物理底部，由宿主现有滚动策略恢复底部跟随。
