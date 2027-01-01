# 项目说明

DSH 插件 `dsh-plugin-practical-tool-bundle`，一个包内按顺序包含 5 个功能行：

- **简洁模式**：15 工具，`read` 上限 1000 行，统一控制完整静态系统提示词与官方工具描述。
- **Agent 优化**：精简工具 Schema、允许 Shell 并行、后台任务等待规范、`pwsh` 替换为 `bash`、`change_workdir`、更好的 `grep` & `glob`。
- **体验优化**：右栏能力增强、更宽的右栏、Shell 保持连接、禁止过渡动画、加载项目 Claude 技能、推理报错自动重试、非正常结束 Turn 允许 Fork、经典 Markdown 样式、快捷继续会话。
- **小工具**：重启按钮、清理会话按钮。
- **官方插件配置**：在单面板集中配置并开关官方可选特性。

# 文档索引

- [how-it-works.md](./docs/how-it-works.md)：行结构、路由、构建分块与前端装卸机制。
- [known-risks.md](./docs/known-risks.md)：本包已知风险、宿主限制与宿主搜索升级核对。
- [rdt/cases.md](./rdt/cases.md)：本包隔离真机测试用例、触发标记与断言清单。
- [rdt/pitfalls.md](./rdt/pitfalls.md)：本包专属真机排错与宿主漂移记录。
