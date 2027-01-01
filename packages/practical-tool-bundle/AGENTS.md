# 项目说明

DSH 插件 `dsh-plugin-practical-tool-bundle`（中文标题「DSH实用工具组合包」）。仓库通用命令、工作区规则、Spec Kit 流程与写作规范见根 [AGENTS.md](../../AGENTS.md)，硬性工程原则见根[宪章](../../.specify/constitution.md)。

一个包内按顺序包含 5 个功能行：

- **简洁模式**：15 工具，`read` 上限 1000 行，统一控制完整静态系统提示词与官方工具描述。
- **Agent 优化**：精简工具 Schema、允许 Shell 并行、后台任务等待规范、`pwsh` 替换为 `bash`、`change_workdir`、更好的 `grep` & `glob`。
- **体验优化**：侧栏能力增强、Shell 保持连接、禁止过渡动画、加载项目 Claude 技能、推理报错自动重试、非正常结束 Turn 允许 Fork、经典 Markdown 样式。
- **小工具**：重启按钮、清理会话按钮。
- **官方插件配置**：在单面板集中配置并开关官方可选特性。

开发与升级核对要点：

- 本包构建开启 `tsdown --minify` 且输出无 `.d.ts` 声明文件。
- 涉及工具影子注册、限制调整或工具包装时遵循根[宪章](../../.specify/constitution.md)原则 VIII。
- 升级 `@deepseek-ai/dsh` 版本时按[开发文档](../../docs/development.md#宿主-glob-与-grep-的替换)核对 `betterSearch`。

# 文档索引

- [README.md](./README.md)：面向用户的功能简介。
- [how-it-works.md](./docs/how-it-works.md)：行结构、路由与前端装卸机制。
- [known-risks.md](./docs/known-risks.md)：已知风险与宿主限制。
- [rdt/cases.md](./rdt/cases.md)：本包隔离真机测试用例与断言清单。
- [rdt/pitfalls.md](./rdt/pitfalls.md)：本包真机测试排错与宿主漂移记录。
