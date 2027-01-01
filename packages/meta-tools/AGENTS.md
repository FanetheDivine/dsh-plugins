# 项目说明

DSH 插件 `dsh-plugin-meta-tools`：为模型提供工作区与会话元工具（工作区列表、会话创建/分叉/读写日志、模型与预设查询）。仓库通用命令、工作区规则、Spec Kit 流程与写作规范见根 [AGENTS.md](../../AGENTS.md)，硬性工程原则见根[宪章](../../.specify/constitution.md)。

- 本包是仓内唯一保留 `.d.ts` 类型声明的公共上游包，通过 `pnpm build:types` 生成声明供下游插件（如 `packages/lark-bridge`）引用。
- 修改公开导出或契约类型时，联动执行受影响下游包的 `full-check`（`pnpm --filter ...dsh-plugin-meta-tools full-check`）。

# 文档索引

- [README.md](./README.md)：面向用户的元工具说明。
- [how-it-works.md](./docs/how-it-works.md)：插件的构造方式与元工具运行流程。
- [known-risks.md](./docs/known-risks.md)：已知风险与宿主限制。
