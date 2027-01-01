# Research: 统一审查与重构六合一仓库文档、Spec Kit 与 Skills

## Repository Findings

本次对照六个独立源仓库（`dsh-plugin-practical-tool-bundle`、`dsh-plugin-skill-folder`、`dsh-plugin-template`、`dsh-plugin-better-mcp`、`dsh-plugin-lark-bridge`、`dsh-plugin-meta-tools`）与当前 monorepo 的全部 44 份 Markdown 文档、`.specify/**`、`.agents/skills/**`、根配置与单测进行全量只读审计，确认四类核心问题：

### 1. 六个源仓库内容与流程缺口

- **根 `AGENTS.md` 缺失通用规则**：
  - `# 写作规范` 丢失六仓共有的两类禁用句式（堆叠否定「A，不 B，不 C」与「不是 A，而是 B」）。
  - `## 关于 issue 的说明` 丢失两类具体场景示例。
  - `practical-tool-bundle` 原 `# 发布前检查`（密码、令牌、私钥与本机专属路径不得进入提交含提交历史）未在根级保留。
  - `# 文档索引` 第 34 行未提及 `packages/<pkg>/rdt/`。
- **根 `docs/` 残留单仓模板内容且丢失多包通用规则**：
  - `docs/development.md` 仍保留单仓 `pnpm dev`、`dsh-plugin-template-dev`、`file:///<repo>/dist/index.mjs`、`pnpm build:types`（与第 74 行矛盾）及单仓模板 `## 文件地图`（`src/demo-tool.ts`、`src/client/demo-dock.tsx`、`ci.yml` 默认禁用 publish）；丢失 `dsh plugin add` 本地加载方式、`pnpm dedupe --check`、`npm trust github` Trusted Publishing 首次绑定流程；且混入 `practical-tool-bundle` 单包专属的「宿主 glob 与 grep 的替换」。
  - `docs/testing.md` 仍保留单仓模板 16 文件测试清单（含 `tests/plugin.test.ts`、`tests/config-form.test.ts` 等），缺失实际根测试（`tests/affected.test.ts`、`tests/package-agents-docs.test.ts`、`tests/release-scripts.test.ts`）；仍写 `package.json 锁定版本` 而非 `pnpm-workspace.yaml` `catalog:`；进出包清单缺失 `icon.svg`、`rows`、`assets` 与排除目录 `rdt`、`docs`、`worktrees`；丢失「工具注册」真机触发条件。
  - `docs/i18n.md` 缺失多行插件行元数据规范（`rows/<子路径>/locale/*.json`、`./<子路径>/locale/*.json`、`./<子路径>/icon`、`icon.svg` 36×36 规范）、`"./icon": "./icon.svg"` 与 `"icon.svg"` 清单声明、英文界面文字 sentence case 约束、用户可见文案禁破折号与括号约束、模型面向工具契约保持英文规则及单包命令参数。
  - `docs/scripts.md` 漏列 `.agents/skills/real-device-test/scripts/browser-ops.ts` 与各包 `rdt/` 辅助文件。
  - `docs/documentation.md` 未定义根与 `packages/<pkg>/` 的多层文档结构与单向引用规则，丢失 `locale/` 与 `rows/` 元数据同步要求。
  - `docs/template-conversion.md` 丢失维护 `packages/template` 本身时保持 `demo_echo` 示例、README 与测试可用的约束。
- **各子包专属内容丢失或漂移**：
  - `packages/practical-tool-bundle`：丢失中文标题「DSH实用工具组合包」、多行构建与 27 个 client chunk / 文件地图说明、`rdt/cases.md` 丢失 `E8`、`E14`、触发标记 `[RDT_FORCE_TURN_ERROR]` / `[RDT_PARALLEL_SHELL]` 与 `DSH_PRACTICAL_TOOLS_PROBE=1`（且 `A3`/`E3`/`E4` 开关数过期为 12/5/6，实际为 14/6/7）；`docs/how-it-works.md:272,274` 仍引用已删 `scripts/prune-dist-types.ts` 与单仓 `pnpm release`；`docs/known-risks.md:43` 称 `preset-lite` 无配置面板，与 `docs/how-it-works.md:29` 矛盾。
  - `packages/skill-folder`：原 `SKILL.md` 的 25 个真机用例清单（`A1`、`B0`–`B11`、`C0`–`C11`）、`$DSH_HOME/skills` 样例种子与 `RDT_PATCHED_DIST=1` 未迁入 `rdt/cases.md`；`docs/how-it-works.md:151,175` 引用不存在的 `README`「分组」节并误写 `cordis`/`schemastery` 在 `dependencies`；`docs/known-risks.md:29,84,90,96` 残留不存在的 `README`「安装」节、`conversation.composer.dock` 示例行文案及错误的 `plugins.row.config`（实际为 `plugins.bundle.config`）。
  - `packages/template`：丢失 `z.toJSONSchema` 宿主升级核对清单（`ECHO_PARAMETERS`、`lossless-json.ts`）；缺失 `rdt/cases.md`（原 `A1`、`B1`–`B7`、`C1`–`C6`）；`README.md:3` 为 `private: true` 的私有模板挂了 npm 版本徽标；`docs/how-it-works.md:215` 写单仓 `pnpm release`。
  - `packages/better-mcp`：`README.md:15` 截图仍指向旧独立仓库 `FanetheDivine/dsh-plugin-better-mcp`；原 `A1`、`B1`–`B5`、`C1`–`C5` 真机用例清单未迁入 `rdt/cases.md`；`rdt/cases.md` 残留 `src/demo-tool.ts`。
  - `packages/lark-bridge`：原 `A1`、`B1`–`B7`、`C1`–`C5` 真机用例清单与 `RDT_GUI_PING` / `HOLD_CASE` 说明未完整迁入 `rdt/cases.md`；`docs/change-categories.md` 为单仓模板残留且非本包专属。
  - `packages/meta-tools`：丢失包专属 `config.<tool>.{label,description}` / `config.group.<分组键>` 字典键约束、14 工具契约约束与 README 权限/边界同步规则；`README.md:68-70` 含违反 README 规范的 `## 开发` 节与断链 `./docs/development.md`；缺失 `rdt/cases.md`（实际 `rdt/run-test.ts` 与 `rdt/browser-test.ts` 已实现 `A1`、`B1`–`B6`、`C1`–`C5`）。
- **Spec Kit 与 Skills 缺口与行为冲突**：
  - 11 个 `speckit-*` skill 中 8 个未做 monorepo 适配：`speckit-specify` 未明确读取受影响包 `AGENTS.md`/`docs/` 且未体现 `[Unit: Function I/O]` / `[Real-Device: DSH]` 标注；`speckit-plan` 与 `plan-template.md` 缺少函数边界清单、隔离真机场景、跨包依赖传导与 `packages/<pkg>/` 布局；`speckit-tasks` 与 `tasks-template.md` 缺少函数边界单测、真机任务、`pnpm --filter` `full-check` 收尾与 `packages/<pkg>/` 路径；`speckit-analyze` 与 `speckit-converge` 未读取受影响包 `packages/<pkg>/AGENTS.md`；`speckit-implement` 未要求按受影响包执行 `full-check` 与 `--pkg <pkg>` 真机验证；`speckit-worktree-finish` 第 22 行写死全仓 `pnpm full-check` 且与 `release-archive.ts` 存在 `## Unreleased` 格式冲突。
  - `scripts/release-archive.ts` 使用 `# Changelog\n` 模板并原样归档首行标题后全部正文，而 `release/SKILL.md:18` 与 `speckit-worktree-finish/SKILL.md:20` 要求写入 `## Unreleased` 下，会导致空 `## Unreleased` 绕过空校验及归档文件嵌套 `## Unreleased`。
  - `.agents/skills/release/SKILL.md` 第 54 行丢失 Trusted Publishing 排障提示，且混用 `<pkg>`（短名或完整包名）与 `packages/<pkg>/` 目录名；`wait-npm-version.ts` 缺 `--pkg` 时回退根私有 `package.json` 报错不友好。
  - `.agents/skills/real-device-test/SKILL.md` 丢失 9 个通用环境变量表、`--state`/`--port`/`--json` 说明、mock 重启规则、阶段 4 留档规则、内联指令校验细节与 `register-workspace.ts`；`references/cases.md` 与 `references/pitfalls.md` 残留 `demo_echo`、`src/demo-tool.ts`、单仓 `pnpm build`、已删除的「SKILL.md 阶段 3 表格」引用，且 `pitfalls.md:12` 的 `setup-env.ts --json` 缺少必填 `--pkg <pkg>`。
  - 根 `.gitignore` 丢失 `.env`、`.env.*`、`coverage/` 等条目（违背 `speckit-implement/SKILL.md:24` 对 `.env*` 忽略的预期）；根 `tsconfig.scripts.json` 漏检 `packages/*/tsdown.config.ts` 与 `packages/*/vitest.config.ts`（6 个源仓库均纳入类型检查）。

### 2. 六仓相同内容仍残留于各子包的重复项

- **6 份 `packages/*/docs/known-risks.md`** 重复复制全仓公共章节：`## 宿主版本`（通用说明）、`## 安装 rc 依赖`、`## 共享宿主实例`（通用说明）、`## 严格配置`、`## 国际化`、`## Windows 长路径`（含 `finish-worktree.ts` 说明）。
- **5 份 `packages/*/docs/how-it-works.md`** 重复通用「插件组成 / 入口契约 / 依赖复用 / 打包与发布」说明。
- **4 份 `packages/*/rdt/cases.md`**（`better-mcp`、`lark-bridge`、`practical-tool-bundle`、`skill-folder`）与根 `.agents/skills/real-device-test/references/cases.md` 重复率 85%–99%。
- **3 份 `packages/*/rdt/pitfalls.md`**（`lark-bridge`、`practical-tool-bundle`、`skill-folder`）与根 `.agents/skills/real-device-test/references/pitfalls.md` 重复率 80%–98%。
- **`packages/lark-bridge/docs/change-categories.md`** 为通用单仓模板文档，不含 `lark-bridge` 专属内容。

### 3. 文档层级与引用方向违规、断链汇总

目标层级为严格有向无环图（DAG）：
- 根 `AGENTS.md` → 根 `README.md`、根 `docs/*.md`、`packages/*/AGENTS.md`
- `packages/*/AGENTS.md` → `packages/*/README.md`、`packages/*/docs/*.md`、`packages/*/rdt/*.md`
- 同层兄弟文档可按需互引；**下层禁止引用上层**，且静态 `docs/` 与 `.specify/constitution.md`、`.agents/skills/` 之间消除反向/循环引用。

审计发现的违规总数：
- **断链 15 处**：`./i18n.md`（6 处）、`../SKILL.md#控制模型响应内联指令`（4 处）、`./development.md#*`（4 处）、`./testing.md#发布回归与升级提醒`（1 处）；另有 2 处失效文本节引用（`skill-folder` 指向不存在的 README「分组」「安装」节）及 1 处旧独立仓库外链（`better-mcp/README.md:15`）。
- **反向（下层引用上层）引用 28+ 处**：
  - `docs/development.md:113,133` → `../AGENTS.md`；
  - `packages/template/AGENTS.md:5` → `../../docs/template-conversion.md`（同时被 `tests/package-agents-docs.test.ts:157` 固化）；
  - 各 `packages/*/docs/*.md` → `../../../AGENTS.md`、`../../../docs/development.md`、`../../../.specify/constitution.md`、`../../../.agents/skills/*`；
  - 各 `packages/*/rdt/*.md` → `../SKILL.md`、`.agents/skills/real-device-test/scripts/*` 与「SKILL.md 阶段 3」。
- **循环引用 4 组**：
  - `.specify/constitution.md`（原则 II、III、VII）↔ `docs/{testing,documentation,scripts}.md:3`（3 组 2-环）；
  - `docs/testing.md:11` ↔ `.agents/skills/real-device-test/SKILL.md:8`（1 组 2-环）。

### 4. 静态文档中的历史对比措辞与宪章边界重叠

- **历史对比、迁移叙述与过期版本号 38 处**：
  - 过期版本号：`0.4.0-rc.1`（`better-mcp`、`lark-bridge`、`meta-tools` 的 `known-risks.md`）、`0.2.2-rc.5` / `rc.5`（`better-mcp`）、`meta-tools 0.2.3`（`lark-bridge`），而当前 `pnpm-workspace.yaml` `catalog:` 锁定 `0.4.1-alpha.1`；静态文档不应硬编码会随升级漂移的精确版本号。
  - 历史对比与迁移叙述：`better-mcp/docs/host-service-dependencies.md`（`历史缺陷`、`曾把...`、`修复后成立`）、`better-mcp/docs/how-it-works.md`（`仍接受历史日志`、`继续保留`）、`lark-bridge/docs/how-it-works.md`（`旧...被接受`、`新文案与历史文案`、`历史缺失`、`仅为历史报告保留`、`不再返回`、`新增...旧台账`、`不再只看到`）、`lark-bridge/docs/known-risks.md`（`旧版本创建的`、`旧版组合包并存`、`不再生效`、`新旧文案`、`新通知/旧通知`）、`meta-tools/docs/known-risks.md`（`先移除旧行`、`与旧实现不同`、`先...再移除...` 一次性迁移步骤）、`practical-tool-bundle/docs/{how-it-works,known-risks}.md`（`合并后不再声明旧三行`、`合并行`、`0.4.0-alpha.1 及以上版本解除`、`继续内联`）、`practical-tool-bundle/rdt/cases.md`（断言已删除旧行名，同时违背禁止测试历史已删功能名原则）、`skill-folder/docs/known-risks.md`（`修复前已写入会话的历史重复块`）、各 `rdt/pitfalls.md`（多处 `旧版宿主` / `旧版 loader` / `旧版 Node`）。
- **静态文档与 `.specify/constitution.md` 边界倒置与重复**：
  - 宪章原则 II、III、VII 当前为空壳单行跳转，真正的变更期 `MUST`/`禁止` 门禁散落在静态文档 `docs/testing.md`、`docs/documentation.md`、`docs/scripts.md`、`docs/i18n.md` 与 `docs/development.md:49` 中。
  - 反之，宪章原则 I、IV、VIII 混入了静态拓扑、日常 `check` 命令、包名硬编码（`dsh-plugin-meta-tools`、`dsh-plugin-lark-bridge`、`dsh-plugin-practical-tool-bundle` 的内部源码路径与 `E1`/`E9`），而 `docs/development.md` 又复述了宪章原则 I、IV、VI 及 `AGENTS.md` 的 Spec Kit 流程表，宪章治理表又第三次复述各 Spec Kit 阶段检查项。
  - `tests/package-agents-docs.test.ts` 当前固化了 `docs/development.md` 承载「宿主 glob 与 grep 的替换」及 `packages/template/AGENTS.md` 反向链接 `../../docs/template-conversion.md` 的旧结构，需要随新规范同步升级为全仓文档层级、零死链、零反向引用与零循环引用守护测试。

## Technical Decisions

### Decision 1: 静态文档严格单向层级与公共风险收口

- **Decision**: 建立四层静态文档有向无环图（L0 根 `AGENTS.md` → L1a 根 `docs/*.md` 与 L1b `packages/*/AGENTS.md`；L1b → L2 `packages/*/README.md`、`packages/*/docs/*.md`、`packages/*/rdt/*.md`），新增根 `docs/known-risks.md` 统一承载全仓公共插件与 monorepo 风险，全部 6 个子包的 `docs/known-risks.md` 与 `docs/how-it-works.md` 只保留包专属内容。
- **Rationale**: 宿主在访问子包时保证上层 `AGENTS.md` 已在会话上下文中；下层零反向引用彻底消除冗余与死链；独立 `docs/known-risks.md` 与各子包命名对齐，避免膨胀 `docs/development.md`。
- **Alternatives considered**: 将公共风险塞入 `docs/development.md` 或保留在各子包 `known-risks.md` 中——前者使开发指南臃肿失焦，后者违反六仓相同内容抽离原则。

### Decision 2: 自包含宪章 v7.0.0 与静态文档零重复解耦

- **Decision**: 将全部变更期 `MUST`/`禁止`/`SHOULD` 约束集中收口到自包含的 `.specify/constitution.md`（版本号按 MAJOR 递增至 `7.0.0`），删除宪章对 `docs/*.md` 的链接、单包内部路径硬编码与重复的 6 行 Spec 阶段明细表；根 `docs/*.md` 仅保留静态事实、目录地图、命令清单与运行机制参考，删除所有指向 `.specify/constitution.md`、`AGENTS.md` 与 `.agents/skills/` 的链接。
- **Rationale**: 消除宪章与 `docs/{testing,documentation,scripts}.md` 之间的 3 组循环引用，并满足「静态文档只写静态事实、宪章只在变更时查看且零重复」。
- **Alternatives considered**: 保留宪章指向 `docs/*.md` 的跳转——无法消除循环引用，且会导致静态文档继续承载变更期硬门禁。

### Decision 3: 单包专属升级核对与契约归位子包

- **Decision**: 将 `practical-tool-bundle` 的「宿主 `glob` 与 `grep` 核对」迁入 `packages/practical-tool-bundle/docs/known-risks.md`（并同步更新同包 `how-it-works.md`、`src/better-search/index.ts` 与 `rdt/browser-test.ts` 的引用/注释）；将 `template` 的 `z.toJSONSchema` 升级核对迁入 `packages/template/docs/known-risks.md`；删除单仓残留 `packages/lark-bridge/docs/change-categories.md`。
- **Rationale**: 单包专属约束归位对应子包后，子包内文档间仅存在同层平级引用，消除所有向根文档的反向引用。
- **Alternatives considered**: 将各包专属升级检查堆叠在根 `docs/development.md`——违反单一归属与公共/专属分离原则。

### Decision 4: `CHANGELOG.md` 归档脚本与发版流程一致化

- **Decision**: 在 `scripts/release-archive.ts` 的 `planArchive()` 中兼容剥离可选前导 `## Unreleased` 标题，使空 `## Unreleased` 返回空正文并避免归档文件嵌套 `## Unreleased`；同时统一 `release/SKILL.md` 与 `speckit-worktree-finish/SKILL.md` 约定在 `# Changelog` 下直接记录条目；改进 `.agents/skills/release/scripts/wait-npm-version.ts` 在缺少 `--pkg` 时的报错引导。
- **Rationale**: 既与当前全部 6 个 `packages/*/CHANGELOG.md` 的 `# Changelog` 初始模板一致，又向后兼容手动写入 `## Unreleased` 的场景。
- **Alternatives considered**: 强制重写全部 `CHANGELOG.md` 模板为包含 `## Unreleased`——修改成本更高且仍需在归档脚本剥离标题。

### Decision 5: 全仓静态文档单测自动化守护

- **Decision**: 升级 `tests/package-agents-docs.test.ts` 覆盖全仓静态 Markdown 文档的相对链接解析、单向层级约束、零循环引用、零旧独立仓库 URL、零过期版本号、6 包 `rdt/cases.md` 完整性及索引 100% 覆盖；并在 `tsconfig.scripts.json` 中纳入 `packages/*/tsdown.config.ts` 与 `packages/*/vitest.config.ts`。
- **Rationale**: 通过 `pnpm check:root` 自动化门禁防止未来提交重新引入死链、反向引用或模板残留。
- **Alternatives considered**: 仅人工审查不写守护单测——后续变更容易回退。

