# 项目说明

DSH 插件 `dsh-plugin-lark-bridge`：通过 `lark-cli` 的 bot 身份接收飞书私聊消息并注入 DSH 会话，提供通知用户工具与 `SA-调度会话` 预设以支持飞书远程派发和统一管理任意会话。仓库通用命令、工作区规则、Spec Kit 流程与写作规范见根 [AGENTS.md](../../AGENTS.md)，硬性工程原则见根[宪章](../../.specify/constitution.md)。

- 本包通过 `workspace:*` 依赖 `dsh-plugin-meta-tools`，发布与打包时由 `pnpm pack` 改写为确切版本号。
- 本包构建开启 `tsdown --minify` 且输出无 `.d.ts` 声明文件。
- 清单与发布 tarball 不携带 `lark-cli` 或 `@larksuite/cli`。

# 文档索引

- [README.md](./README.md)：面向用户的插件简介、使用与预设。
- [how-it-works.md](./docs/how-it-works.md)：插件构造、鉴权、消息与会话流程。
- [dispatch-signals.md](./docs/dispatch-signals.md)：调度信号的紧急、重要、日志三类与投递方式。
- [known-risks.md](./docs/known-risks.md)：已知风险与宿主限制。
- [change-categories.md](./docs/change-categories.md)：本包 spec 的变更类别说明。
- [rdt/cases.md](./rdt/cases.md)：本包隔离真机测试用例说明。
- [rdt/pitfalls.md](./rdt/pitfalls.md)：本包真机测试排错记录。
