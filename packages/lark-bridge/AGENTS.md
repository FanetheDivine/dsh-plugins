# 项目说明

DSH 插件 `dsh-plugin-lark-bridge`：通过 `lark-cli` 的 bot 身份接收飞书私聊消息并注入 DSH 会话，提供通知用户工具与 `SA-调度会话` 预设以支持飞书远程派发和统一管理任意会话。

# 文档索引

- [how-it-works.md](./docs/how-it-works.md)：插件构造、鉴权、消息与会话流程。
- [dispatch-signals.md](./docs/dispatch-signals.md)：调度信号的紧急、重要、日志三类与投递方式。
- [known-risks.md](./docs/known-risks.md)：本包已知风险与宿主限制。
- [rdt/cases.md](./rdt/cases.md)：本包隔离真机测试用例清单。
- [rdt/pitfalls.md](./rdt/pitfalls.md)：本包专属真机排错记录。
