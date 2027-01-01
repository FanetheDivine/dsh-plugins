# Research: 为全仓子包补齐精简版 AGENTS.md

## Repository Findings

- 根级 [AGENTS.md](../../AGENTS.md) 已集中维护 Monorepo 通用规则（常用命令、公共文档索引、主工作区约束、Spec Kit 开发流程、提交规则与写作规范），避免在子包重复维护。
- 仅 [packages/practical-tool-bundle/AGENTS.md](../../packages/practical-tool-bundle/AGENTS.md) 已存在，目前仅包含 2 条包专属约束（工具变更性能与引用稳定、宿主 `glob` 与 `grep` 替换），缺少该包功能总览与包内文档索引。
- 其余 5 个子包（`packages/skill-folder`、`packages/better-mcp`、`packages/meta-tools`、`packages/lark-bridge`、`packages/template`）当前均无 `AGENTS.md`。
- 各子包实际存在的文档文件：
  - `packages/practical-tool-bundle`：`README.md`、`docs/how-it-works.md`、`docs/known-risks.md`、`rdt/cases.md`、`rdt/pitfalls.md`
  - `packages/skill-folder`：`README.md`、`docs/how-it-works.md`、`docs/known-risks.md`、`rdt/cases.md`、`rdt/pitfalls.md`
  - `packages/better-mcp`：`README.md`、`docs/configuration.md`、`docs/how-it-works.md`、`docs/known-risks.md`、`docs/host-service-dependencies.md`、`rdt/cases.md`
  - `packages/meta-tools`：`README.md`、`docs/how-it-works.md`、`docs/known-risks.md`
  - `packages/lark-bridge`：`README.md`、`docs/how-it-works.md`、`docs/dispatch-signals.md`、`docs/known-risks.md`、`docs/change-categories.md`、`rdt/cases.md`、`rdt/pitfalls.md`
  - `packages/template`：`README.md`、`docs/how-it-works.md`、`docs/known-risks.md`
- 6 个子包的 `package.json` 均通过 `files` 白名单控制发布内容，`AGENTS.md` 不在任何包的 `files` 白名单内，新增子包 `AGENTS.md` 不影响 npm tarball 边界。
- 根宪章 [.specify/constitution.md](../../.specify/constitution.md) 原则 III 规定单一事实源与包专属说明归属；原则 V 要求所有跟踪文件仅包含公网 URL 或仓库内相对路径；原原则 VIII「包专属约束」仅指向 `packages/practical-tool-bundle/AGENTS.md`。
- 用户已明确决策：原 `packages/practical-tool-bundle/AGENTS.md` 中的「工具变更性能与引用稳定」进入根总宪章 `.specify/constitution.md`；「宿主 glob 与 grep 的替换」移出宪章与 `AGENTS.md`，只进入开发文档 [docs/development.md](../../docs/development.md) 的依赖升级核对步骤。
- 当前引用旧「宪章原则 IX」的位置共 4 处，需同步改指向开发文档：
  - [packages/practical-tool-bundle/docs/how-it-works.md](../../packages/practical-tool-bundle/docs/how-it-works.md) 第 87 行
  - [packages/practical-tool-bundle/docs/known-risks.md](../../packages/practical-tool-bundle/docs/known-risks.md) 第 56 行
  - [packages/practical-tool-bundle/src/better-search/index.ts](../../packages/practical-tool-bundle/src/better-search/index.ts) 第 3 行注释
  - [packages/practical-tool-bundle/rdt/browser-test.ts](../../packages/practical-tool-bundle/rdt/browser-test.ts) 第 2647 行注释
- 根 [docs/documentation.md](../../docs/documentation.md) 规定技术文档之间引用仅放链接或 `AGENTS.md` 文档索引条目说明，禁止复述其他技术文档内容。
- [packages/lark-bridge/docs/change-categories.md](../../packages/lark-bridge/docs/change-categories.md) 第 17 行仍指向 `../AGENTS.md#开发流程`，在单仓结构中「开发流程」位于根 [AGENTS.md](../../AGENTS.md)。
