# 项目说明

DSH 插件 `dsh-plugin-meta-tools`：为模型提供工作区与会话元工具（工作区列表、会话创建/分叉/读写日志、模型与预设查询）。

专属约束：

- 本包通过 `pnpm build:types` 保留 `.d.ts` 类型声明供下游插件引用；修改公开导出或契约类型时，联动执行下游包的 `full-check`（`pnpm --filter ...dsh-plugin-meta-tools full-check`）。
- 14 个工具的名称、参数、说明、错误与返回与 `tests/contract.test.ts` 保持一致；配置开关与工具名一一对应（`session_model` 因默认模型键占用，对应开关 `session_switch_model`），新增工具同步补充同名开关、字典键（`config.<tool>.label` 与 `config.<tool>.description`）、分组归属、文档与测试；移除或重命名工具前先向用户确认，修改工具契约在 spec 中说明兼容性影响。

# 文档索引

- [README.md](./README.md)：面向用户的元工具说明、权限控制与安全边界。
- [how-it-works.md](./docs/how-it-works.md)：插件的构造方式、元工具运行流程与前端字典结构。
- [known-risks.md](./docs/known-risks.md)：本包已知风险与宿主限制。
- [rdt/cases.md](./rdt/cases.md)：本包隔离真机测试用例清单。
