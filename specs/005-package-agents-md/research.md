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

## Technical Decisions

### Decision 1: 总宪章原则 VIII 升格与版本号递增

- **Decision**: 将原 `packages/practical-tool-bundle/AGENTS.md` 中的「工具变更性能与引用稳定」改写为面向全仓的正式原则 VIII 写入 `.specify/constitution.md`，替代原仅指向组合包的占位原则「VIII. 包专属约束」，并将宪章版本由 `5.0.0` 递增为 `6.0.0`（`Last Amended: 2027-01-01`）。
- **Rationale**: 「工具变更性能与引用稳定」约束所有在会话作用域注册工具影子、调整限制或包装工具定义的插件能力，属于全仓级工程原则；按宪章治理规则，删除并重新定义原则属于 MAJOR 变更。各包说明文件的存放归属已由原则 III 涵盖。
- **Alternatives considered**: 保留旧原则 VIII 再新增原则 IX —— 会在移除两条原组合包条款后留下无实际条目的空壳原则 VIII，不够精炼。

### Decision 2: 「宿主 glob 与 grep 的替换」归属开发文档

- **Decision**: 将「宿主 glob 与 grep 的替换」的宿主版本升级核对步骤与移除条件写入根 [docs/development.md](../../docs/development.md) 的 `## 依赖升级` 小节下，作为唯一事实源；全仓 4 处旧「宪章原则 IX」引用改指向该小节。
- **Rationale**: 该核对步骤属于每次升级 `@deepseek-ai/dsh` 时执行的开发者操作指引，与 `docs/development.md` 的「依赖升级」清单天然同源，无需进入每个会话默认注入的宪章或 `AGENTS.md`。
- **Alternatives considered**: 仅写入 `packages/practical-tool-bundle/docs/how-it-works.md` —— 不符合用户「只进开发文档」的明确要求，且升级宿主版本时开发者首先查阅的是根 `docs/development.md`。

### Decision 3: 子包 `AGENTS.md` 统一精简结构与自动化校验

- **Decision**: 全部 6 个 `packages/<pkg>/AGENTS.md` 统一采用三段精简结构：`# 项目说明`（含包定位与特殊契约，附根 `AGENTS.md` 与宪章链接）、`# 文档索引`（覆盖包内现有 `README.md`、`docs/*.md` 与存在的 `rdt/*.md`），并在根 `tests/package-agents-docs.test.ts` 中增加文档一致性单测，验证 6 包覆盖率、相对链接有效性、无通用章节重复与零旧「原则 IX」残留。
- **Rationale**: DSH 自动叠加根 `AGENTS.md` 与子包 `AGENTS.md`，精简结构可消除冗余同时保留每个包的完整上下文；根级单测可持续防回归。
- **Alternatives considered**: 仅手工核对不写单测 —— 后续新增包内文档或新增子包时容易遗漏索引或引入死链。
- 根 [docs/documentation.md](../../docs/documentation.md) 规定技术文档之间引用仅放链接或 `AGENTS.md` 文档索引条目说明，禁止复述其他技术文档内容。
- [packages/lark-bridge/docs/change-categories.md](../../packages/lark-bridge/docs/change-categories.md) 第 17 行仍指向 `../AGENTS.md#开发流程`，在单仓结构中「开发流程」位于根 [AGENTS.md](../../AGENTS.md)。
