# 项目说明

DSH 插件参考模板 `dsh-plugin-template`（`private: true`，不发布到 npm）。用于示范最小可运行的宿主工具、前端槽位、配置页表单、单测与隔离真机测试结构。仓库通用命令、工作区规则、Spec Kit 流程与写作规范见根 [AGENTS.md](../../AGENTS.md)，硬性工程原则见根[宪章](../../.specify/constitution.md)。

- 从本模板新增插件包时，按 [template-conversion.md](../../docs/template-conversion.md) 的步骤清单操作。
- 本包构建开启 `tsdown --minify` 且输出无 `.d.ts` 声明文件。

# 文档索引

- [README.md](./README.md)：模板简介与示例能力说明。
- [how-it-works.md](./docs/how-it-works.md)：插件的构造方式与运行流程。
- [known-risks.md](./docs/known-risks.md)：已知风险与宿主限制。
