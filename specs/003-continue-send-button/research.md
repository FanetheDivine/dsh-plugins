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

## Technical Decisions

### Decision 1: 槽位条目包装

- **Decision**: 可逆包装 `conversation.composer.bar` 槽位中 `module` 为 `@deepseek-ai/dsh-client-ui-conversation` 的条目组件，沿用宿主 `InputBar` 渲染三角图标、标签、tooltip 与禁用逻辑。
- **Rationale**: 宿主组件内部拥有全部输入框状态与无障碍结构，包装层只需代理 `useProjection` 与 `retry`，关闭或停用时按现有 `extend-turn-fork` 模式还原条目组件引用，无需重写输入框。
- **Alternatives considered**: DOM 注入按钮或修改宿主卡片样式会脱离宿主状态与主题，更新宿主后易失效；自定义完整输入框组件会复制宿主大量交互逻辑。

### Decision 2: 继续投影合成

- **Decision**: 包装 `useProjection`，仅当宿主 `conversationContinuation` 为 `null` 且当前普通会话存在用户或助手消息时返回内部哨兵序号，让宿主输入框按自身规则显示继续三角。
- **Rationale**: 宿主 `InputBar` 仍负责运行中、草稿、附件、队列、阻止、权限、子代理等全部原生条件判断；本扩展只扩展「有消息的空闲禁用态」这一缺失分支。
- **Alternatives considered**: 改写 `useSession` 或 `disabled` 会破坏宿主阻止与权限语义；直接替换输入框会失去宿主后续升级收益。

### Decision 3: 继续动作与公开接口

- **Decision**: 事件窗口纯函数判定「有消息」与「最后模型输出是否非空 text」，动作在点击时实时计算。text 场景通过 `Session.prompt([{ type: 'text', text: 'continue your work' }], 'queue')` 发送用户消息；非 text 场景在宿主已给真实失败序号时调用宿主原 `retry`，否则经宿主继续路由提交空继续请求。
- **Rationale**: 复用宿主公开会话接口与现有错误继续路径，兼容宿主手动继续的空请求语义；点击时实时读取事件窗口避免渲染闭包过期。
- **Alternatives considered**: 通过输入框草稿与 `submit()` 模拟发送需要写草稿并依赖内部提交流程；始终发送文本 `continue your work` 不符合非 text 场景保持上下文不变的要求。

### Decision 4: 配置与分包

- **Decision**: 在「体验优化」行新增默认开启的 volatile 开关 `continueSession`，新增前端按需分包 `client.continue-session.js`，同步行状态路由、配置面板、中英文字典、构建清单与测试。
- **Rationale**: 与本包现有 `extendTurnFork`、`classicMarkdown` 等体验优化能力的配置与热切换机制一致；独立分包保持按需加载边界。
- **Alternatives considered**: 常驻根行会增加未开启用户的加载成本；并入现有分包会混淆能力生命周期。
