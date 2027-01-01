# 项目说明

DSH 插件 `dsh-plugin-better-mcp`：可视化管理 MCP 服务器与 OAuth 鉴权，按会话控制 MCP 工具的可见性与懒加载。仓库通用命令、工作区规则、Spec Kit 流程与写作规范见根 [AGENTS.md](../../AGENTS.md)，硬性工程原则见根[宪章](../../.specify/constitution.md)。

- 本包构建开启 `tsdown --minify` 且输出无 `.d.ts` 声明文件。
- 隔离真机环境会复制 `rdt/test-mcp-server.ts` 到隔离 profile 目录作为本地 MCP 测试服务。

# 文档索引

- [README.md](./README.md)：面向用户的插件简介与面板截图。
- [configuration.md](./docs/configuration.md)：YAML 配置参考。
- [how-it-works.md](./docs/how-it-works.md)：插件构造、OAuth 流程与工作区代理机制。
- [known-risks.md](./docs/known-risks.md)：已知风险与宿主限制。
- [host-service-dependencies.md](./docs/host-service-dependencies.md)：宿主行停用的影响与依赖方处置。
- [rdt/cases.md](./rdt/cases.md)：本包隔离真机测试用例说明。
