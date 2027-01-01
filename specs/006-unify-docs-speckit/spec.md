# Feature Specification: 统一审查与重构六合一仓库文档、Spec Kit 与 Skills

**Feature Branch**: `docs/006-unify-docs-speckit`

**Created**: 2027-01-01

**Status**: Draft

**Affected Packages**: `root`, `packages/practical-tool-bundle`, `packages/skill-folder`, `packages/template`, `packages/better-mcp`, `packages/lark-bridge`, `packages/meta-tools`

**Input**: User description: "按以下标准审查和优化文档/speckit/skill等：1. 这六个仓库的所有内容和流程都可以在新仓库中找到；2. 六个仓库的相同内容全都被抽到公共部分；3. 文档结构合理 AGENTS -> docs/ & 子包的AGENTS，子包AGENTS -> 子包的docs，上一层级可以引用下一层级，但下一层级不引用上一层级，这是因为宿主可以确保在访问下一层级时上一层级一定在会话上下文中；4. 3中的文档只描述静态事实，不和过去比较；宪章则是变更时才需要看的，注意内容不要重复。"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 全量找回六仓内容与流程并抽离公共部分 (Priority: P1)

维护者或 AI Agent 在新 monorepo 中查询任意插件的功能说明、构建与发布流程、国际化规范、排障手册、真机测试用例或脚手架约束时，能够找齐原六个独立仓库的全部有效内容与工作流，且六仓共有的规则、风险与操作说明只保存在根级公共文档或共享 skill 中，各子包不再重复拷贝。

**Why this priority**: 保证六合一合并后信息零丢失、流程可走通、公共维护只有单一事实源。

**Independent Test**: 逐项对照 `research.md` 中列出的六仓缺口清单与重复清单，确认全部有效内容与流程已在对应归属层落位，且 6 个子包下不再残留公共风险、公共真机指南或模板残留文档。

**Acceptance Scenarios**:

1. **Given** 根 `AGENTS.md`、根 `docs/*.md` 与 6 个子包文档已完成整合，**When** 检查根级公共文档（`AGENTS.md`、`docs/development.md`、`docs/testing.md`、`docs/documentation.md`、`docs/i18n.md`、`docs/scripts.md`、`docs/template-conversion.md`），**Then** 全部单仓模板残留（`dsh-plugin-template-dev`、`src/demo-tool.ts` 文件地图、模板 16 文件测试清单、过时 `pnpm dev`/`pnpm build` 命令）已清除，且六仓共有内容（禁用句式、issue 示例、发布前敏感信息检查、多行行元数据与图标 i18n、Trusted Publishing 绑定、monorepo 文件地图与根测试清单、公共插件运行机制与已知风险、`browser-ops.ts` 清单）均在根级有唯一归属。`[Unit: Function I/O]`
2. **Given** 6 个子包各自维护 `packages/<pkg>/AGENTS.md`、`README.md`、`docs/*.md` 与 `rdt/*.md`，**When** 检查每个子包目录，**Then** 六仓中缺失的包专属内容已补齐（包括 `practical-tool-bundle` 中文标题、多行/分块构建与宿主 `glob`/`grep` 升级核对及 `E8`/`E14` 与最新开关数，`skill-folder` 的 25 个真机用例与 `RDT_PATCHED_DIST`，`template` 的 `z.toJSONSchema` 升级核对、模板维护约束与 14 个真机用例，`better-mcp` 的 11 个真机用例与新仓库截图 URL，`lark-bridge` 的 13 个真机用例，`meta-tools` 的 12 个真机用例、字典键与 14 工具契约），且子包内不再重复全仓公共风险（如 `安装 rc 依赖`、`Windows 长路径`、通用 `宿主版本`/`国际化`）或共享真机推导/排障正文。`[Unit: Function I/O]`
3. **Given** 仓库根配置包含 `.gitignore` 与 `tsconfig.scripts.json`，**When** 执行根级与全仓类型检查及脚本校验，**Then** `.gitignore` 覆盖 `.env` / `.env.*` / `coverage/` 等必要忽略项，且 `packages/*/tsdown.config.ts` 与 `packages/*/vitest.config.ts` 重新纳入类型检查范围。`[Unit: Function I/O]`

---

### User Story 2 - 建立严格单向的静态文档层级结构 (Priority: P1)

开发者或 AI Agent 在任意目录阅读文档时，文档按照「根 `AGENTS.md` → 根 `docs/` 与各子包 `AGENTS.md`；子包 `AGENTS.md` → 子包 `README.md` / `docs/` / `rdt/`」的单向层级组织。上层可以索引和引用下层，下层绝不反向引用上层，且全仓 Markdown 文档零死链、零循环引用。

**Why this priority**: 宿主的 `AGENTS.md` 分层加载机制已保证访问下层时上层必然在上下文中；消除反向引用、死链与循环引用可彻底杜绝信息漂移和上下文冗余。

**Independent Test**: 运行根级自动化文档结构校验单测，扫描全仓 40+ 份 Markdown 文档的所有相对链接与路径引用，验证 0 死链、0 反向引用、0 循环引用且 100% 索引覆盖。

**Acceptance Scenarios**:

1. **Given** 仓库所有静态文档分为三层（L0：根 `AGENTS.md`；L1a：根 `docs/*.md`；L1b：`packages/*/AGENTS.md`；L2：`packages/*/docs/*.md` 与 `packages/*/rdt/*.md`），**When** 扫描每一份 Markdown 文档的相对链接与上层文档路径引用，**Then**：
   - L0 可引用 L1a、L1b 及根 `README.md`；
   - L1a 仅引用同层 L1a 兄弟文档，不引用 L0、`.specify/constitution.md` 或 `.agents/skills/*`；
   - L1b 仅引用所属子包内的 L2 与 `README.md`，不引用 L0、L1a、`.specify/*` 或 `.agents/*`；
   - L2 仅引用所属子包内的 L2 兄弟文档与 `README.md`，不引用 L1b、L0、L1a、`.specify/*` 或 `.agents/*`。`[Unit: Function I/O]`
2. **Given** 全部 6 个插件子包均包含 `README.md`、`docs/*.md` 与 `rdt/*.md`，**When** 校验全仓所有 Markdown 相对链接与锚点，**Then** 全部链接指向真实存在的文件与标题，0 死链、0 失效文本节引用、0 旧独立仓库 URL，且各子包 `AGENTS.md` 100% 索引本包全部 Markdown 文档。`[Unit: Function I/O]`
3. **Given** 自动化守护单测 `tests/package-agents-docs.test.ts` 运行于 `pnpm check:root`，**When** 任何提交引入死链、反向引用、循环引用或未索引子包文档，**Then** 单测必然失败并指出具体违规文件与引用目标。`[Unit: Function I/O]`

---

### User Story 3 - 静态事实与变更期宪章彻底解耦、零重复 (Priority: P1)

阅读者查看根及子包静态文档时，读到的全部是当前仓库的静态事实，没有任何新旧对比、历史缺陷叙述、一次性迁移步骤或已过期版本号；在执行 Spec Kit 变更流程时查阅 `.specify/constitution.md`，读到的全部是变更期必须遵守的硬性约束与治理规则，且与静态文档之间零内容重复、零循环互指。

**Why this priority**: 消除阅读静态文档时的历史噪声与版本漂移，并让宪章真正成为自包含、无重复的变更期硬门禁。

**Independent Test**: 逐条比对静态文档与 `.specify/constitution.md`，确认静态文档无历史对比措辞与硬编码过期版本，宪章不链接 `docs/*.md` 且不包含静态目录地图、日常命令或特定包内部源码路径，两者零规则复述。

**Acceptance Scenarios**:

1. **Given** 全仓静态文档（根 `AGENTS.md`、`README.md`、`docs/*.md` 及全部 `packages/*/{AGENTS.md,README.md,docs/*.md,rdt/*.md}`），**When** 审查其中全部条目，**Then** 所有文档仅陈述当前静态事实，不含新旧对比、迁移步骤、历史缺陷回顾、已删功能断言或硬编码过期版本号（如 `0.4.0-rc.1`、`0.2.2-rc.5`、`rc.5`、`meta-tools 0.2.3`）。`[Unit: Function I/O]`
2. **Given** `.specify/constitution.md` 定位为变更期硬约束，**When** 审查其原则 I–VIII 与治理条款，**Then** 宪章自包含全部变更期 `MUST`/`禁止`/`SHOULD` 约束（收拢原散落在 `docs/testing.md`、`docs/documentation.md`、`docs/scripts.md`、`docs/i18n.md`、`docs/development.md` 的硬门禁，补齐单向引用、静态事实、`pnpm peers check`、替换后同步更新测试/文档、敏感信息禁入历史、工具注册真机触发及缺失理由），不出现指向 `docs/*.md` 的链接，不复述静态目录地图或日常命令，不硬编码单个包的内部文件路径或用例编号，且移除与各 `speckit-*` skill 重复的阶段明细表。`[Unit: Function I/O]`
3. **Given** 根 `docs/*.md`（`development.md`、`testing.md`、`documentation.md`、`scripts.md`、`i18n.md`、`template-conversion.md`），**When** 审查其内容，**Then** 各文档只描述当前架构、目录、命令、清单、操作步骤与运行时机制等静态事实，不重复宪章中的变更期硬性门禁条款，且不链接 `.specify/constitution.md`。`[Unit: Function I/O]`

---

### User Story 4 - Spec Kit、发布与真机测试 Skills 全量适配 Monorepo 且端到端一致 (Priority: P2)

开发者或 AI Agent 执行 Spec Kit 开发流程、单包发布（`release`）或隔离真机测试（`real-device-test`）时，全部 skill、模板与关联脚本在 monorepo 下语义一致、参数准确、无单仓残留，能够按受影响包正确完成规划、检查、实现、归档与验证。

**Why this priority**: 保证仓库内全部自动化与半自动化工作流在六合一结构下无断层、无命令报错、无漏检子包约束。

**Independent Test**: 逐一核对全部 11 个 `speckit-*` skill、5 个 `.specify/templates/*`、`release` skill 与归档/等待脚本、`real-device-test` skill 与共享 references，并通过根级单测验证脚本行为与模板/skill 一致性。

**Acceptance Scenarios**:

1. **Given** `.agents/skills/speckit-*` 与 `.specify/templates/*`，**When** 走查完整 Spec Kit 生命周期（`worktree-create` → `specify` → `plan` → `tasks` → `analyze` / `converge` → `implement` → `worktree-finish`），**Then** 每个阶段均明确适配 monorepo：读取受影响包的 `packages/<pkg>/AGENTS.md` 与包内文档、支持 `Affected Packages` 与跨包依赖传导、`specify` 标注 `[Unit: Function I/O]` / `[Real-Device: DSH]`、`plan` 与 `tasks` 覆盖 `packages/<pkg>/` 布局、函数边界单测、真机 `--pkg <pkg>` 与受影响范围 `full-check`、`analyze`/`converge` 逐条核对宪章与受影响包 `AGENTS.md`、`worktree-finish` 按受影响范围或锁文件变更执行校验并提醒确认真机结论。`[Unit: Function I/O]`
2. **Given** `release/SKILL.md`、`speckit-worktree-finish/SKILL.md`、`scripts/release-archive.ts` 与 `.agents/skills/release/scripts/wait-npm-version.ts`，**When** 检查发版与 CHANGELOG 归档约定，**Then** `CHANGELOG.md` 格式约定与 `scripts/release-archive.ts` 行为完全一致（不会产生嵌套 `## Unreleased` 或绕过空校验），`release/SKILL.md` 补回 Trusted Publishing 排障提示并区分 `<pkg>` 与 `packages/<dir>/`，`wait-npm-version.ts` 在缺少 `--pkg` 时输出明确引导错误。`[Unit: Function I/O]`
3. **Given** `.agents/skills/real-device-test/SKILL.md`、`references/cases.md`、`references/pitfalls.md` 与全部 6 个包的 `packages/<pkg>/rdt/{cases,pitfalls}.md`，**When** 审查命令示例、环境变量与分工，**Then** `SKILL.md` 补全 9 个通用环境变量表、`--state`/`--port`/`--json` 参数、`register-workspace.ts`、mock 重启规则、阶段 4 留档规则与内联指令校验细节；共享 `references/` 清除模板 `demo_echo`/`src/demo-tool.ts` 与单仓命令残留并修复 `setup-env.ts --pkg <pkg>`；6 个包均拥有纯包专属的 `rdt/cases.md`（以及存在包专属排障时的 `rdt/pitfalls.md`）且零重复共享正文。`[Unit: Function I/O]`

---

### Edge Cases

- `packages/template` 为 `private: true` 私有参考包，其 `README.md` 不应展示误导性的 npm 发布徽标，其 `docs/how-it-works.md` 不应给出对其失效的发版命令；`packages/template/AGENTS.md` 不得反向链接 `../../docs/template-conversion.md`（新建插件包指引由根 `AGENTS.md` → `docs/template-conversion.md` 向下提供）。
- `packages/meta-tools` 是上游类型提供方，`packages/lark-bridge` 通过 `workspace:*` 依赖它：两者在各自 `AGENTS.md` 或 `docs/` 中陈述自身静态依赖契约即可，不引用上层文档，也不硬编码已淘汰的过渡版本或一次性迁移步骤。
- `packages/practical-tool-bundle/docs/how-it-works.md` 与 `known-risks.md` 需要引用本包的「宿主 `glob` 与 `grep` 替换核对」时，该核对内容迁入 `packages/practical-tool-bundle/docs/`（并由 `packages/practical-tool-bundle/AGENTS.md` 索引），实现同包平级引用，彻底消除对根 `docs/development.md` 的反向引用。
- `packages/practical-tool-bundle/src/better-search/index.ts` 与 `packages/practical-tool-bundle/rdt/browser-test.ts` 中若存在引用旧根文档位置的代码注释，需同步指向包内新位置，并通过该包 `full-check` 保持构建产物新鲜。
- `packages/*/README.md` 属于面向 npm 与 GitHub 用户的文档，遵循用户文档规则：指向仓库内资产（如 `packages/better-mcp/docs/assets/panel.png`）使用当前 monorepo 的 GitHub 绝对 URL，省略开发者章节与相对文档链接。
- `scripts/release-archive.ts` 与 `wait-npm-version.ts` 的调整必须保持纯 `node:*` 零外部依赖、可擦除 TypeScript 语法、输出克制，并同步覆盖函数边界单测。
- `.specify/constitution.md` 修订必须按治理规则递增语义化版本号（因重新组织原则内容与边界，按 MAJOR 递增至 `7.0.0`）并更新 `Last Amended` 日期。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 根 `AGENTS.md` MUST 补齐六仓共有的写作禁用句式、`issue` 场景示例、发布前敏感信息检查提示与 `packages/<pkg>/rdt/` 索引说明，并仅承担仓库概览、子包列表、常用入口命令、根文档索引、主工作区规则、Spec Kit 触发与提交规则、写作规范。
- **FR-002**: 根 `docs/*.md`（`development.md`、`testing.md`、`documentation.md`、`scripts.md`、`i18n.md`、`template-conversion.md`）MUST 全部更新为当前 monorepo 静态事实：
  - 清除所有单仓模板残留（`dsh-plugin-template-dev`、`src/demo-tool.ts` 文件地图、模板测试文件表、无 `--filter` 单仓命令、矛盾的 `build:types` 描述）；
  - 补齐六仓共有的静态规则与操作参考（多行行元数据与图标 i18n、包图标导出、`dsh plugin add`、`pnpm dedupe --check`、npm Trusted Publishing 绑定流程、全仓公共插件风险、完整 monorepo 文件地图与根测试文件清单、`browser-ops.ts` 与各包 `rdt/` 文件说明、模板包自身维护说明）；
  - 移除单包专属内容（将 `practical-tool-bundle` 的「宿主 `glob` 与 `grep` 的替换」迁回 `packages/practical-tool-bundle/`）；
  - 移除与 `.specify/constitution.md` 重复的变更期 `MUST`/`禁止` 门禁条款，以及全部指向 `AGENTS.md`、`.specify/constitution.md` 或 `.agents/skills/*` 的反向/循环链接。
- **FR-003**: `.specify/constitution.md` MUST 重构为自包含的变更期硬约束文档：
  - 集中承载全仓变更期 `MUST`/`禁止`/`SHOULD` 约束（原则 I–VIII，收拢原位于 `docs/testing.md`、`docs/documentation.md`、`docs/scripts.md`、`docs/i18n.md`、`docs/development.md` 的硬门禁，并补齐单向文档层级、静态事实、`pnpm peers check`、`peerDependencies` 不进排除表、替换后同步更新测试/文档、敏感信息禁入提交历史、工具注册真机触发、各原则理由）；
  - 消除全部指向 `docs/*.md` 的链接、消除静态目录地图与日常命令复述、消除单包内部源码路径/用例编号/包名硬编码；
  - 精简治理章节，移除与 `speckit-*` skill 重复的 6 行阶段明细表；
  - 按语义化治理规则递增版本号并更新 `Last Amended`。
- **FR-004**: 全仓文档层级 MUST 严格遵循单向引用规范并在自动化单测 `tests/package-agents-docs.test.ts` 中固化校验：
  - 根 `AGENTS.md` → 根 `README.md`、根 `docs/*.md`、`packages/*/AGENTS.md`；
  - 根 `docs/*.md` → 仅同层 `docs/*.md`；
  - `packages/*/AGENTS.md` → 仅本包 `README.md`、`docs/*.md`、`rdt/*.md`；
  - `packages/*/docs/*.md` 与 `packages/*/rdt/*.md` → 仅本包 `README.md`、`docs/*.md`、`rdt/*.md`；
  - 全仓所有静态 Markdown 文档 0 死链、0 反向引用、0 循环引用、0 旧独立仓库 URL、100% 包内文档索引覆盖。
- **FR-005**: 全仓静态文档（根 `AGENTS.md`、`README.md`、`docs/*.md` 与 6 个子包下全部 `AGENTS.md`、`README.md`、`docs/*.md`、`rdt/*.md`）MUST 仅描述当前静态事实，彻底删除所有新旧对比、迁移步骤、历史缺陷回顾、已删功能断言与硬编码过期版本号（`0.4.0-rc.1`、`0.2.2-rc.5`、`rc.5`、`meta-tools 0.2.3` 等）。
- **FR-006**: 6 个子包文档 MUST 去重并补全各自的包专属内容：
  - 从全部 `packages/*/docs/known-risks.md` 与 `how-it-works.md` 移除重复的全仓公共章节（已沉淀至根 `docs/`），删除无包专属内容的 `packages/lark-bridge/docs/change-categories.md`；
  - 补齐 6 个子包缺失的包专属技术说明、契约约束与升级核对项（含 `practical-tool-bundle` 的宿主 `glob`/`grep` 核对与多行构建/中文标题、`template` 的 `z.toJSONSchema` 核对与示例维护、`meta-tools` 的 14 工具契约与字典键规范、`skill-folder` 修正错误节引用与槽位/依赖事实、`better-mcp/README.md` 更新截图 URL、`meta-tools/README.md` 移除开发者节与断链、`template/README.md` 去除私有包 npm 徽标）；
  - 为全部 6 个子包提供精简、零重复的包专属 `packages/<pkg>/rdt/cases.md`（补齐源仓丢失的 `practical-tool-bundle` `E8`/`E14` 及最新开关数、`skill-folder` 25 用例、`better-mcp` 11 用例、`lark-bridge` 13 用例、`meta-tools` 12 用例、`template` 14 用例）及仅含包专属条目的 `rdt/pitfalls.md`（存在包专属排障时）。
- **FR-007**: `.agents/skills/speckit-*`（全部 11 个）与 `.specify/templates/*` MUST 完成全量 monorepo 适配并消除缺口：
  - `speckit-specify`、`speckit-plan`、`speckit-tasks`、`speckit-analyze`、`speckit-converge`、`speckit-implement`、`speckit-worktree-finish` 一致落实 `Affected Packages`、读取受影响包 `packages/<pkg>/AGENTS.md` 与包内文档、`[Unit: Function I/O]` / `[Real-Device: DSH]` 标注、函数边界单测、真机 `--pkg <pkg>`、按受影响范围/锁文件变更执行 `full-check` 及真机结论确认；
  - 更新 `spec-template.md`、`plan-template.md`、`tasks-template.md` 适配 `packages/<pkg>/` 结构并清除单仓/异构语言占位残留。
- **FR-008**: `.agents/skills/real-device-test/` 与 `.agents/skills/release/` 及关联脚本 MUST 补全缺失内容并消除冲突：
  - `real-device-test/SKILL.md` 补回 9 个通用环境变量表、`--state`/`--port`/`--json` 说明、`register-workspace.ts`、mock 重启与阶段 4 留档规则、内联指令校验细节；
  - `real-device-test/references/{cases,pitfalls}.md` 清除 `demo_echo`/`src/demo-tool.ts`、修复 `setup-env.ts --pkg <pkg>`、更新为 `pnpm --filter` 与 `<pkg-name>@<version>` tag 写法、删除「SKILL.md 阶段 3 表格」失效指引；
  - 统一 `CHANGELOG.md` 格式约定与 `scripts/release-archive.ts` 归档行为（消除 `## Unreleased` 嵌套与空校验绕过），并在 `tests/release-scripts.test.ts` 与 `tests/script-utils.test.ts` 覆盖边界单测；
  - `release/SKILL.md` 补回 Trusted Publishing 排障说明并区分 `<pkg>` 与 `packages/<dir>/`；`wait-npm-version.ts` 在未传 `--pkg` 且无目标版本时给出明确报错引导。
- **FR-009**: 根 `.gitignore` MUST 补齐 `.env`、`.env.*`、`coverage/` 等忽略条目；根 `tsconfig.scripts.json` MUST 重新纳入 `packages/*/tsdown.config.ts` 与 `packages/*/vitest.config.ts` 的类型检查，且同步修正各包 `tsdown.config.ts` 中过时的 `build:types` 注释。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `pnpm check:root` 以退出码 0 通过，包含 `tests/package-agents-docs.test.ts` 对全仓 40+ 份静态 Markdown 文档的自动校验：0 死链、0 反向引用、0 循环引用、0 旧独立仓库 URL、0 过期版本号残留、100% 子包文档索引覆盖。
- **SC-002**: 全部 6 个插件子包 100% 具备包专属 `packages/<pkg>/rdt/cases.md` 且收录六仓全部有效真机用例编号；`packages/*/rdt/{cases,pitfalls}.md` 不再复述 `.agents/skills/real-device-test/references/` 通用正文；`packages/*/docs/known-risks.md` 不再复述全仓公共风险章节。
- **SC-003**: `.specify/constitution.md` 零链接指向 `docs/*.md`、零单包内部路径硬编码、零重复 `speckit-*` 阶段明细表；根 `docs/*.md` 零链接指向 `AGENTS.md` 或 `.specify/constitution.md` 且零复述宪章 `MUST` 门禁。
- **SC-004**: 11 个 `speckit-*` skill、5 个 `.specify/templates/*`、`release` 与 `real-device-test` skill 全部完成 monorepo 对齐，`CHANGELOG.md` 归档与 `wait-npm-version.ts` 单测全部通过；全仓 `pnpm full-check` 以退出码 0 通过。

## Assumptions

- **历史单仓归档不纳入本次迁移**：六个源仓库迁移前的历史 `specs/*` 目录（上千份已完结单仓需求文档）与历史 `changelogs/CHANGE.*.md` 归档文件保持不迁入，新仓库自 `specs/001-*` 与新版本周期起维护。
- **运行时源码与测试代码重构不纳入本次范围**：本次聚焦文档、宪章、Spec Kit、skills、配置与少量直接关联工作流的脚本/注释（`scripts/release-archive.ts`、`wait-npm-version.ts`、`.gitignore`、`tsconfig.scripts.json`、`tests/package-agents-docs.test.ts` 及注释同步）；不改造各插件运行时功能代码、不重构 `packages/lark-bridge/rdt/*.ts` 脚本实现、不抽取 `packages/*/tests/support/*` 共享测试工具、不统一各包 `engines.node` 或补放每包 `License` 文件。
- **不涉及前端 UI、DOM、宿主装载或前后端 HTTP 通信改动**：无需执行隔离真机测试（`[Real-Device: DSH]` 不适用），验证范围为全仓 `pnpm full-check` 与新增/更新的根级单测。
- **CHANGELOG 格式统一方案**：以 `scripts/release-archive.ts` 兼容剥离可选 `## Unreleased` 标题（或直接在 `# Changelog` 下写条目并统一文档约定）保证两者严格一致，具体实现细节在 `/speckit-plan` 阶段定稿。
