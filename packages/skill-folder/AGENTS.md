# 项目说明

DSH 插件 `dsh-plugin-skill-folder`：把全局技能归入文件夹，让模型目录只显示文件夹摘要，并提供 `skill_search` 工具与配置页。仓库通用命令、工作区规则、Spec Kit 流程与写作规范见根 [AGENTS.md](../../AGENTS.md)，硬性工程原则见根[宪章](../../.specify/constitution.md)。

- 本包构建开启 `tsdown --minify` 且输出无 `.d.ts` 声明文件。
- 隔离真机环境使用官方 `web` 默认 profile，并在隔离 `DSH_HOME/skills/` 预置样本全局技能。

# 文档索引

- [README.md](./README.md)：面向用户的插件功能与使用建议。
- [how-it-works.md](./docs/how-it-works.md)：插件的构造方式、目录折叠与运行流程。
- [known-risks.md](./docs/known-risks.md)：已知风险与宿主限制。
- [rdt/cases.md](./rdt/cases.md)：本包隔离真机测试用例与断言清单。
- [rdt/pitfalls.md](./rdt/pitfalls.md)：本包真机测试排错与定位记录。
