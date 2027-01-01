---
description: "Task list for 006 unify docs, constitution, speckit and skills"
---

# Tasks: 统一审查与重构六合一仓库文档、Spec Kit 与 Skills

**Input**: Design documents from `/specs/006-unify-docs-speckit/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

**Organization**: 按阶段与用户故事拆分，每阶段产出对应独立提交。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行执行（涉及不同文件且无未完成前置依赖）
- **[Story]**: 对应用户故事（`US1`、`US2`、`US3`、`US4`）

## Path Conventions

- 根级：`AGENTS.md`、`.gitignore`、`tsconfig.scripts.json`、`docs/`、`.specify/`、`.agents/skills/`、`scripts/`、`tests/`
- 子包：`packages/<pkg>/{AGENTS.md,README.md,tsdown.config.ts,docs/,rdt/,src/}`

---

## Phase 1: Setup & 根配置修复

**Purpose**: 补齐根 `.gitignore` 忽略项、恢复各包构建/测试配置的类型检查，并清理过时 `build:types` 注释。

- [X] T001 [P] [US1] 补齐 `.env`、`.env.*`、`coverage/`、`results.json`、`browser-results.json`、`shots/`、`.rdt-pinned` 到 `.gitignore`
- [X] T002 [P] [US1] 在 `tsconfig.scripts.json` 中纳入 `packages/*/tsdown.config.ts` 与 `packages/*/vitest.config.ts` 的类型检查
- [X] T003 [P] [US1] 清理过时 `build:types` 注释：`packages/practical-tool-bundle/tsdown.config.ts`、`packages/skill-folder/tsdown.config.ts`、`packages/template/tsdown.config.ts`

---

## Phase 2: Foundational — 根 `AGENTS.md` 与自包含宪章 `v7.0.0`

**Purpose**: 确立 L0 入口与变更期宪章的清晰边界，为全仓静态文档与 skills 改造提供唯一基线。

- [X] T004 [P] [US3] 重构 `.specify/constitution.md` 至 `v7.0.0`：收拢全仓变更期 `MUST`/`禁止`/`SHOULD` 硬门禁（原则 I–VIII，补齐单向文档层级、静态事实、`pnpm peers check`、`peerDependencies` 不进排除表、替换后同步更新测试/文档、敏感信息禁入提交历史、工具注册真机触发与各原则理由），删除所有 `../docs/` 链接、单包内部源码路径/用例编号硬编码、日常命令与重复的 6 行 Spec 阶段明细表
- [X] T005 [P] [US1] 更新根 `AGENTS.md`：补齐两条禁用句式、`issue` 场景示例、发布前敏感信息检查、`docs/known-risks.md` 与 `packages/<pkg>/rdt/` 索引，消除与宪章及 `docs/` 的重复正文

---

## Phase 3: User Story 1 & 3 — 根级静态文档重写 (`docs/*.md`)

**Goal**: 根 `docs/*.md` 全面反映 monorepo 当前静态事实，收口六仓公共内容，清除全部模板残留、反向引用、循环引用与变更期 `MUST` 门禁复述。

**Independent Test**: 审查全部 7 份根 `docs/*.md`，确认 0 单仓残留、0 指向 `AGENTS.md`/`.specify/constitution.md`/`.agents/skills/` 的链接、0 历史对比与 0 宪章门禁复述。

- [X] T006 [P] [US1] 新增 `docs/known-risks.md` 收口全仓公共插件与 monorepo 已知风险（宿主版本、rc 依赖 `minimumReleaseAgeExclude`、共享宿主实例、前端产物与配置面板、严格配置、国际化回退、Windows 长路径）
- [X] T007 [P] [US1] 重写 `docs/development.md`：更新本地加载（含 `dsh plugin add` 与 `packages/<pkg>/dist`）、热更新、前端构建（删除矛盾 `build:types`）、CI 与 Trusted Publishing 首次绑定流程、依赖升级（含 `pnpm dedupe --check`，移出 `practical-tool-bundle` 专属宿主 `glob`/`grep` 核对）与真实 monorepo 文件地图；删除重复 Spec Kit 流程表、宪章/AGENTS/skill 链接与 `a[href]` 门禁
- [X] T008 [P] [US1] 重写 `docs/testing.md`：保留三层测试静态架构、`tsconfig.test.json`、完整进出包事实清单与真实根 `tests/` 清单；移除 `MUST`/`禁止` 门禁、单仓模板测试表与指向宪章/skill 的循环链接
- [X] T009 [P] [US3] 重写 `docs/documentation.md`：保留多层文档静态归属表（根与 `packages/<pkg>/`）、单向引用层级结构图与文件组织事实；移除已收口到宪章原则 III 的 `MUST`/`禁止` 门禁与循环链接
- [X] T010 [P] [US1] 重写 `docs/scripts.md`：保留 `tsconfig.scripts.json` 运行事实与全仓脚本清单（补齐 `browser-ops.ts` 与各包 `rdt/` 说明）；移除已收口到宪章原则 VII 的 `MUST`/`禁止` 门禁与循环链接
- [X] T011 [P] [US1] 重写 `docs/i18n.md`：保留元数据与前端字典静态架构、补齐包图标 `./icon`、多行 `rows/<子路径>/locale/*.json` 与 `icon.svg`（36×36）规范、新增语言步骤与 monorepo 校验命令；移除已收口到宪章原则 VI 的 `## 约束` 门禁
- [X] T012 [P] [US1] 更新 `docs/template-conversion.md`：补回维护 `packages/template` 自身的示例可用性说明，清除向上引用 `AGENTS.md` 的硬编码表述

---

## Phase 4: User Story 1, 2 & 3 — 子包文档与 RDT 重构（A 组：`practical-tool-bundle`、`skill-folder`、`template`）

**Goal**: 消除 A 组三个子包全部断链、反向引用、公共章节重复与历史对比措辞，补齐缺失的包专属内容与真机用例清单。

**Independent Test**: 检查三个子包的 `AGENTS.md`、`README.md`、`docs/*.md` 与 `rdt/*.md`，确认 0 死链、0 反向引用、0 历史对比、0 过期版本号且 100% 保留包专属内容与真机用例。

- [X] T013 [P] [US2] 更新 `packages/practical-tool-bundle/AGENTS.md`、`packages/practical-tool-bundle/docs/how-it-works.md`、`packages/practical-tool-bundle/docs/known-risks.md`、`packages/practical-tool-bundle/src/better-search/index.ts` 与 `packages/practical-tool-bundle/rdt/browser-test.ts`：补回中文标题「DSH实用工具组合包」、多行/分块构建与源码地图；将「宿主 `glob` 与 `grep` 核对」迁入同包 `docs/known-risks.md` 并改为平级链接；修复 `preset-lite` 配置面板矛盾、删 `prune-dist-types.ts` 与单仓发布残留、删公共风险章节与历史对比及硬编码版本号
- [X] T014 [P] [US1] 重写 `packages/practical-tool-bundle/rdt/cases.md` 与 `packages/practical-tool-bundle/rdt/pitfalls.md`：删除与共享 `references/` 重复正文、断链 `../SKILL.md` 及已删旧行断言；补回 `E8`/`E14`、更新 `A3`/`E3`/`E4` 数量、补齐 `[RDT_FORCE_TURN_ERROR]`/`[RDT_PARALLEL_SHELL]` 与 `DSH_PRACTICAL_TOOLS_PROBE=1`；仅保留包专属排障条目
- [X] T015 [P] [US2] 更新 `packages/skill-folder/AGENTS.md`、`packages/skill-folder/docs/how-it-works.md` 与 `packages/skill-folder/docs/known-risks.md`：修复不存在的 README「分组」「安装」节引用、修正 `devDependencies` 与 `plugins.bundle.config` 事实、删模板 `conversation.composer.dock` 残留、删公共风险章节、删断链 `./i18n.md`、反向链接与历史对比措辞
- [X] T016 [P] [US1] 重写 `packages/skill-folder/rdt/cases.md` 与 `packages/skill-folder/rdt/pitfalls.md`：补回源仓全部 25 个真机用例（`A1`、`B0`–`B11`、`C0`–`C11`）、`$DSH_HOME/skills` 种子与 `RDT_PATCHED_DIST=1`；删除共享正文重复、断链 `../SKILL.md`、`plugins.row.config` 残留与通用排障行，修正 `../docs/known-risks.md` 路径
- [X] T017 [P] [US2] 更新 `packages/template/AGENTS.md`、`packages/template/README.md`、`packages/template/docs/how-it-works.md`、`packages/template/docs/known-risks.md` 并新增 `packages/template/rdt/cases.md`：移除 `AGENTS.md` 反向链接 `../../docs/template-conversion.md` 并补回模板示例维护契约与 `rdt/cases.md` 索引；去除私有包 `README.md` npm 徽标；清除 `how-it-works.md` 与 `known-risks.md` 全部 6 处断链、4 处反向引用、单仓发版与公共风险重复，补回 `z.toJSONSchema` 升级核对；新增 `rdt/cases.md` 收录 14 个真机用例（`A1`、`B1`–`B7`、`C1`–`C6`）

---

## Phase 5: User Story 1, 2 & 3 — 子包文档与 RDT 重构（B 组：`better-mcp`、`lark-bridge`、`meta-tools`）

**Goal**: 消除 B 组三个子包全部断链、反向引用、旧仓库 URL、公共章节重复与历史对比措辞，补齐缺失的包专属内容与真机用例清单。

**Independent Test**: 检查三个子包的 `AGENTS.md`、`README.md`、`docs/*.md` 与 `rdt/*.md`，确认 0 死链、0 反向引用、0 历史对比、0 旧独立仓库 URL、0 过期版本号且 100% 保留包专属内容与真机用例。

- [X] T018 [P] [US2] 更新 `packages/better-mcp/README.md`、`packages/better-mcp/docs/configuration.md`、`packages/better-mcp/docs/host-service-dependencies.md`、`packages/better-mcp/docs/how-it-works.md`、`packages/better-mcp/docs/known-risks.md` 与 `packages/better-mcp/rdt/cases.md`：修复 `README.md` 面板截图为 monorepo GitHub 绝对 URL；删除 3 处断链、4 处反向链接、公共风险/依赖复用重复、历史缺陷/兼容对比措辞与过期版本号（`0.4.0-rc.1`、`0.2.2-rc.5`、`rc.5`）；重写 `rdt/cases.md` 收录 11 个真机用例（`A1`、`B1`–`B5`、`C1`–`C5`）与 `MOCK_STEP` / `test-mcp-server.ts` 说明
- [X] T019 [P] [US2] 更新 `packages/lark-bridge/AGENTS.md`、`packages/lark-bridge/docs/how-it-works.md`、`packages/lark-bridge/docs/known-risks.md`、`packages/lark-bridge/rdt/cases.md`、`packages/lark-bridge/rdt/pitfalls.md` 并删除 `packages/lark-bridge/docs/change-categories.md`：移除单仓残留 `change-categories.md` 及其索引；清除全部断链、反向引用、公共风险重复、历史对比措辞与过期版本号（`0.4.0-rc.1`、`meta-tools 0.2.3`）；重写 `rdt/cases.md` 收录 13 个真机用例（`A1`、`B1`–`B7`、`C1`–`C5`、`HOLD_CASE`、`RDT_GUI_PING`），精简 `rdt/pitfalls.md` 至包专属条目（`AuthOverlay`、`rows/<行>/locale/`）
- [X] T020 [P] [US2] 更新 `packages/meta-tools/AGENTS.md`、`packages/meta-tools/README.md`、`packages/meta-tools/docs/how-it-works.md`、`packages/meta-tools/docs/known-risks.md` 并新增 `packages/meta-tools/rdt/cases.md`：在 `AGENTS.md` 补充 14 工具契约摘要与 `rdt/cases.md` 索引；移除 `README.md` 违规的 `## 开发` 节与断链；在 `how-it-works.md` 补回 `config.<tool>.{label,description}` 与 `config.group.<分组键>` 字典键规范并清除断链与反向引用；在 `known-risks.md` 清除公共风险、过期 `0.4.0-rc.1` 与一次性迁移步骤；新增 `rdt/cases.md` 收录 12 个真机用例（`A1`、`B1`–`B6`、`C1`–`C5`）

---

## Phase 6: User Story 4 — Spec Kit、Release、Real-Device-Test Skills 与脚本一致化

**Goal**: 全部 11 个 `speckit-*` skill、5 个 `.specify/templates/*`、`release` 与 `real-device-test` skill 及关联脚本全量适配 monorepo 且端到端一致。

**Independent Test**: 运行 `pnpm check:root` 验证新增脚本边界单测通过，逐一检查全部 skill 与模板的 monorepo 适配、参数准确性与无模板/单仓残留。

### Tests for User Story 4

- [X] T021 [P] [US4] 在 `tests/script-utils.test.ts` 与 `tests/release-scripts.test.ts` 中先补充 `planArchive()` 处理可选 `## Unreleased`（正常剥离、空 `## Unreleased` 返回空正文）及 `wait-npm-version.ts` 缺少 `--pkg` 报错引导的函数边界单测

### Implementation for User Story 4

- [X] T022 [P] [US4] 更新 `scripts/release-archive.ts`（`planArchive` 兼容剥离可选前导 `## Unreleased` 标题）与 `.agents/skills/release/scripts/wait-npm-version.ts`（导出目标解析逻辑并在缺 `--pkg` 时输出明确 `--pkg` 引导错误）
- [X] T023 [P] [US4] 更新 `.specify/templates/spec-template.md`、`.specify/templates/plan-template.md` 与 `.specify/templates/tasks-template.md`：补全 `[Unit: Function I/O]`/`[Real-Device: DSH]` 标注示例、函数边界清单、隔离真机场景与 `packages/<pkg>/` 路径布局，清除单仓与异构语言占位符
- [X] T024 [P] [US4] 更新全部 11 个 `.agents/skills/speckit-*/SKILL.md`：对齐 monorepo 闭环（`Affected Packages`、读取受影响包 `packages/<pkg>/AGENTS.md` 与包内文档、跨包依赖传导、`[Unit: Function I/O]`/`[Real-Device: DSH]`、函数边界单测、`real-device-test --pkg <pkg>`、受影响范围 `full-check` 与统一 `# Changelog` 条目约定）
- [X] T025 [P] [US4] 更新 `.agents/skills/release/SKILL.md`：补回 Trusted Publishing 排障提示、区分 `<pkg>` 与 `packages/<dir>/`、统一 `# Changelog` 条目约定并补充 `--no-push`/`--allow-empty-changelog` 说明
- [X] T026 [P] [US4] 更新 `.agents/skills/real-device-test/SKILL.md`、`.agents/skills/real-device-test/references/cases.md` 与 `.agents/skills/real-device-test/references/pitfalls.md`：补全 9 个通用环境变量表、`--state`/`--port`/`--json`、`register-workspace.ts`、mock 重启与留档规则、内联指令校验细节；清除 `demo_echo`/`src/demo-tool.ts` 与已删「SKILL.md 阶段 3 表格」引用；修复 `setup-env.ts --pkg <pkg>` 与 monorepo 命令/tag 写法

---

## Phase 7: User Story 2 & Polish — 自动化文档守护单测、全仓校验与 Subagent 全量复检

**Purpose**: 固化全仓文档结构自动化门禁，运行全仓 `pnpm full-check`，并分批派发 subagent（每批最多 2 个）重新检查全部四项标准，修复复检发现的任何遗漏。

- [X] T027 [US2] 升级 `tests/package-agents-docs.test.ts`：覆盖全仓 45+ 份静态 Markdown 与 `.specify/constitution.md` 的相对链接解析（0 死链）、严格单向层级（0 反向引用、0 循环引用）、宪章零 `docs/` 链接与零单包路径、6 包 `rdt/cases.md` 与文档索引 100% 覆盖、0 旧独立仓库 URL、0 过期版本号（`0.4.0-rc.1`、`0.2.2-rc.5`）与 0 Windows 盘符路径
- [X] T028 运行 `pnpm check:root` 与全仓 `pnpm full-check`，确认全部检查、类型检查、单测、构建与 `test:dist` 退出码均为 0
- [X] T029 分批派发 subagent（每批最多 2 个）按用户四项标准重新全面审查修改后的仓库，修复复检报告中的全部问题并再次验证 `pnpm full-check` 退出码为 0

---

## Phase 8: Convergence — 验收反馈收敛（`issues.md` I-001 至 I-007）

- [X] T030 按 `issues.md` I-001/I-002/I-003/I-004/I-007 精简根 `AGENTS.md`：移除「包含的包」中的「包内入口」列、「常用命令」中的「隔离真机测试」、`README.md` 与子包说明索引行、「关于 issue 的说明」冗余示例与「写作规范」禁用句式子列表，恢复「主流程」原表格
- [X] T031 按 `issues.md` I-003/I-005/I-006 精简全部 6 个 `packages/*/AGENTS.md`：移除 `README.md` 索引行、无用中文标题及已进入宪章与文档的「专属约束」/重复约束条目
- [X] T032 同步更新 `docs/documentation.md`、`.specify/constitution.md`（v7.0.1）与 `tests/package-agents-docs.test.ts` 的单向层级与索引断言，并更新 `specs/006-unify-docs-speckit/issues.md` 状态为 `Resolved`
- [X] T033 运行 `pnpm format && pnpm full-check` 验证全部检查与测试退出码为 0

---

## Dependencies & Execution Order

- **Phase 1 → Phase 2 → Phase 3 → Phase 4 & 5 → Phase 6 → Phase 7** 依次推进，每阶段完成后运行 `pnpm format` 并独立提交。
- Phase 3 中 T006–T012 全部涉及不同根文档，可并行编写；Phase 4 中 T013–T017、Phase 5 中 T018–T020 均可按包并行编写；Phase 6 中先完成 T021 单测再修改 T022 脚本，T023–T026 文档/模板/skill 可并行更新。
