# 项目说明

DSH 插件 `dsh-plugin-practical-tool-bundle`（中文标题「DSH实用工具组合包」），一个包内按顺序包含 5 个功能行：

- **简洁模式**：15 工具，`read` 上限 1000 行，统一控制完整静态系统提示词与官方工具描述。
- **Agent 优化**：精简工具 Schema、允许 Shell 并行、后台任务等待规范、`pwsh` 替换为 `bash`、`change_workdir`、更好的 `grep` & `glob`。
- **体验优化**：侧栏能力增强、Shell 保持连接、禁止过渡动画、加载项目 Claude 技能、推理报错自动重试、非正常结束 Turn 允许 Fork、经典 Markdown 样式。
- **小工具**：重启按钮、清理会话按钮。
- **官方插件配置**：在单面板集中配置并开关官方可选特性。

专属约束：

- 工具变更协调与影子复用通过 `src/tool-change-coordinator.ts` 与 `src/tool-shadow-reuse.ts` 落地，新增受管工具或包装字段时同步补充单测并回归真机用例 E1 与 E9。
- 每次升级 `@deepseek-ai/dsh` 版本时，按 [known-risks.md](./docs/known-risks.md#宿主-glob-与-grep-核对) 核对 `@deepseek-ai/dsh-tool-fs-search` 实现并运行真机用例 E11。

# 文档索引

- [README.md](./README.md)：面向用户的功能简介。
- [how-it-works.md](./docs/how-it-works.md)：行结构、路由、构建分块与前端装卸机制。
- [known-risks.md](./docs/known-risks.md)：本包已知风险、宿主限制与宿主搜索升级核对。
- [rdt/cases.md](./rdt/cases.md)：本包隔离真机测试用例、触发标记与断言清单。
- [rdt/pitfalls.md](./rdt/pitfalls.md)：本包专属真机排错与宿主漂移记录。
