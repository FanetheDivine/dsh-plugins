# dsh-plugins Monorepo Constitution

## Core Principles

### I. 宿主依赖版本

全仓全部 `@deepseek-ai/*` 依赖及其传递 peer 依赖 MUST 通过根 `pnpm-workspace.yaml` 的 `catalog:` 统一管理，并以同版本 `@deepseek-ai/dsh` 为准：

- `packages/*/package.json` 的 `dependencies`、`devDependencies` 与 `optionalDependencies` 中的 `@deepseek-ai/dsh-*` MUST 引用 `catalog:`，且 `catalog:` 中全部 `@deepseek-ai/dsh-*` 锁定为同一个确切版本。
- 声明 `peerDependencies` 时，`@deepseek-ai/dsh-*` MUST 使用 `>=<锁定版本>` 的兼容范围，且该兼容范围不列入 `minimumReleaseAgeExclude`。
- cordis 子包与其他 `@deepseek-ai/*` 依赖（含 `cordis-plugin-include`、`cordis-plugin-group`、`cosmokit`、`schemastery` 等传递 peer 依赖）MUST 与目标版本 `@deepseek-ai/dsh` 保持一致；升级后 MUST 运行 `pnpm peers check`，并校验 `pnpm-lock.yaml` 中全部 `@deepseek-ai/*` 版本唯一且无未满足的 peer 依赖。
- 全部受 pnpm `minimumReleaseAge` 约束的直接与传递 `@deepseek-ai/*` 依赖 MUST 以 `<包名>@<版本>` 列入根 `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude`，且其中全部 `@deepseek-ai/dsh-*` 条目保持同一锁定版本并清理旧版本残留。
- 包间内部引用 MUST 使用 `workspace:*`，发布前通过 `pnpm pack` 解析为确切版本号。

升级 `@deepseek-ai/dsh` 版本后 MUST 按[迁移指南](https://github.com/deepseek-ai/deepseek-harness/tree/main/docs/upgrade-guide)调整已废弃的 API：

- 处理目标升级区间内每个版本的指南。
- 指南未给出替代 API 时，MUST 向用户确认处理方式：修改实现，或保留现状并在对应包的 `docs/known-risks.md` 记录废弃项、所在版本与指南链接。

升级 `@deepseek-ai/dsh` 版本时 MUST 对照目标版本的宿主公开 API 检查全仓各包实现：

- 检查范围覆盖宿主端与浏览器前端实现，包括自建工具函数、适配封装、兼容写法、类型定义与前端组件。
- 存在可直接改用宿主公开 API 的重复实现时，MUST 替换为直接调用宿主公开 API，删除冗余实现、专属辅助代码与无用依赖，并同步更新对应测试与文档。
- 替换目标 MUST 仅限宿主公开导出的 API 与服务，禁止引用宿主未公开的内部实现。

升级 `@deepseek-ai/dsh` 版本时 MUST 审查第三方包的外部化与内联配置：

- 宿主产物：核对各包 `tsdown.config.ts` 的 `neverBundle`、`alwaysBundle` 与 `package.json` 的依赖归属。
- 浏览器前端产物：对照目标版本宿主冻结模块表核对 `tsdown.config.ts` 的 `PLATFORM_MODULES`。
- 目标版本宿主已提供的包 MUST 保持 external；未提供且进入运行产物的第三方包 MUST 配置为内联。

理由：通过根 `catalog:` 统一宿主与共享依赖版本，避免各包版本漂移与传递依赖多版本并存。

### II. 测试原则

- 代码变更 MUST 同步维护对应测试，覆盖正常输出与边界处理（空值、非法输入、极值、冲突、重复调用与错误分支）；核心逻辑出错时对应测试 MUST 失败。
- 全部测试与支撑文件 MUST 纳入 `typecheck` 与 `lint` 质量门禁。
- Small 层单测 MUST 在纯 Node 单进程中执行纯输入输出断言，通过显式依赖注入、参数传值或假时钟驱动；禁止编写假 DOM、`renderToStaticMarkup` 静态 HTML 断言、假 HTTP 路由胶水、自指断言与测 mock 自身的用例；禁止测试 `README.md`、静态文案、标点风格、CSS 源码字面值、提示词与配置默认值原文及历史已删功能名。
- 全部层级测试 MUST 满足自封闭约束：脱离宿主机隐式状态确定性运行；禁止依赖系统日期与时钟、时区与系统语言、本机绝对路径、用户主目录 `~/.dsh` 与 `~/.gitconfig` 以及外网响应；禁止使用真实短延时控制时序；禁止按系统或权限静默跳过断言；使用隔离临时目录或本地子进程时 MUST 屏蔽宿主机全局配置并在每条用例结束后还原全部临时文件与全局状态。
- 涉及前端 UI、用户交互、DOM、宿主装载、工具注册或前后端 HTTP 通信的变更 MUST 执行四重隔离真机测试：独立锁定版本 `@deepseek-ai/dsh`、独立 `DSH_HOME`、独立 profile、独立仓库外 workspace，且支持多轮并发互不干扰。
- `package-pack` 测试 MUST 结合全量产物新鲜度校验回归发布包进出边界；`@deepseek-ai/dsh` 版本变更后 MUST 提醒用户执行隔离真机测试并说明目标版本号。

理由：以低成本自封闭单测在提交前拦截逻辑与打包回归，并通过四重隔离真机测试验证真实宿主集成行为。

### III. 文档结构与规范

- 技术文档中的每条信息 MUST 只有一个归属文档；技术文档之间引用 MUST 只放链接，禁止相互复述（允许链接及其一句话锚文本、索引条目说明与和代码相关的一句注释理由）；`README.md` 作为用户文档可复述技术文档内容。
- 静态文档层级 MUST 严格遵循单向引用：根 `AGENTS.md` 仅引用根 `docs/`；根 `docs/` 仅引用同层 `docs/`；子包 `AGENTS.md` 由宿主按目录自动注入，仅引用所属子包的 `docs/` 与 `rdt/`；子包 `docs/` 与 `rdt/` 仅引用所属子包内文件（`README.md` 面向终端用户，不纳入 `AGENTS.md` 文档索引）。下层文档禁止反向引用上层文档，静态文档禁止链接本宪章或 `.agents/skills/`。
- 静态文档 MUST 只描述当前静态事实，禁止新旧对比、变更过程叙述、历史缺陷回顾、已删功能断言与硬编码会随升级漂移的精确依赖版本号；本宪章仅在变更流程中查阅，与静态文档内容零重复。
- 公开插件包的 `README.md` 开头 MUST 依次包含插件名、shields.io npm 版本徽标（链接 npmjs.com 包页）与简介，随后是功能列表；MUST 省略安装命令、配置表、工具表、实现细节与面向开发者的内容；存在易混淆功能或配置时增加「使用建议」节；指向仓库内文件与资产的链接 MUST 使用当前仓库的 GitHub 绝对 URL。
- 同步要求：用户可见行为、功能、权限、边界或使用建议变化 MUST 更新对应包的 `README.md` 与 `locale/`、`rows/` 元数据；机制、风险、流程或文件结构变化 MUST 更新对应归属文档。
- Changeset 区分：改动公开插件包（排除私有 `packages/template`）的发布内容（`src/`、运行时配置与依赖、`locale/`、`icon.svg`、`rows/`、`cordis.patch.yml` 或用户向 `README.md`）时，交付前 MUST 通过 `node scripts/add-changeset.ts` 添加 `.changeset/*.md`（各包 `CHANGELOG.md` 由 `changeset version` 自动维护）；纯仓库工程与流程调整（根 `scripts/`、`docs/`、`.github/`、`.specify/`、`.agents/`、`tests/`）、私有包或仅影响子包内部 `tests/`、`rdt/`、`docs/` 的变更 MUST NOT 添加 `.changeset/*.md`。
- 代码注释：文件顶部 MUST 用一两句话说明职责和关键导出；函数与常量 MUST 用一句话说明用途。

理由：配合宿主分层加载机制保持上下文精炼，消除死链、循环引用、历史噪声与跨文档漂移。

### IV. 质量门禁

- 交付与合并前 MUST 通过受影响包及下游依赖方的 `full-check`；根级配置、脚本、公共测试或锁文件变更 MUST 通过全仓 `pnpm full-check`，与 CI 保持一致。
- 插件包 `build` 产物 MUST 开启 `tsdown --minify` 且不在 `dist/` 中输出 `.d.ts` / `.d.ts.map`；仅对外暴露类型供下游插件包引用的上游包允许保留 `.d.ts`；`dev` 保持未压缩；全仓 `typecheck` MUST 完整覆盖源码、脚本、测试及各包构建与测试配置文件。

理由：本地门禁与 CI 一致，源码、类型、脚本与打包问题在提交前暴露，同时精简终端插件包体积。

### V. 公开引用与敏感信息

- 提交到 git 的全部跟踪文件与提交历史 MUST 只引用公网 URL 或仓库内相对路径，范围涵盖代码、配置、文档、skill 与 `specs/`。
- 禁止密码、令牌、私钥、本机绝对路径、指向仓库外的相对路径或依赖以及受限私有 URL 进入提交或提交历史。
- 允许 `<repo>` 占位符与 `http://127.0.0.1:<port>` 运行时说明。

理由：保证公开仓库可审计、可跨环境复现，杜绝敏感凭据与个人目录信息泄露。

### VI. 前端 UI 与国际化

- 涉及前端 UI 的变更 MUST 符合 DSH 原生视觉与交互风格，SHOULD 优先微调并复用宿主前端组件（`@deepseek-ai/dsh-client-ui-primitives`、`@deepseek-ai/dsh-client-schema-form` 与 `--dsw-*` 主题令牌）；需偏离时 MUST 在 `plan.md` 的 Complexity Tracking 记录理由与对齐方式。
- 前端 UI 中 `a` 标签的 `href` MUST 使用含协议与主机的完整 URL。
- 用户可见文案 MUST 经前端字典（`src/client/locales.ts`）或元数据资源（`locale/<语言 id>.json` 与多行插件的 `rows/<子路径>/locale/<语言 id>.json`）提供；组件、样式与逻辑代码 MUST NOT 出现硬编码界面字符串字面量。
- 前端字典与元数据资源 MUST 同时提供 `zh` 与 `en` 且各语言键集一致；英文标题与界面文字 MUST 使用 sentence case；用户可见文案与元数据说明禁止出现破折号与中英文括号补充解释；译文 MUST 保留占位符、斜杠命令与 API 字段名原文；locale 资源 MUST 不含零宽空格 U+200B 与 BOM U+FEFF。
- 元数据与图标资源（`locale/*.json`、`icon.svg`、`rows/`）MUST 在对应包 `package.json` 的 `exports` 与 `files` 中声明；静态图标与图片 MUST NOT 承载需要翻译的文案；面向模型的工具契约文案不经过前端 locale，保持英文并遵循工具契约。

理由：保持插件界面与宿主视觉、主题及语言切换一致，避免桌面端应用内相对链接失效或界面缺字。

### VII. 脚本规范与输出克制

- 仓库全部脚本（`.specify/scripts/`、`scripts/`、`.agents/skills/*/scripts/`）MUST 使用可擦除语法 TypeScript（`.ts`），由 Node >= 24 原生直接运行，并纳入 `typecheck` 与 `lint` 质量门禁。
- 文档、skill 与帮助输出中的调用示例 MUST 统一写作 `node <仓库相对路径>.ts`，保证跨平台一致可执行。
- 可独立执行的 CLI 脚本 MUST 包含 `#!/usr/bin/env node` 首行、LF 行尾、Git 索引 `100755` 可执行位及 `-h` / `--help` 用法说明。
- `.specify/scripts/`、`scripts/` 与 `.agents/skills/release/scripts/` MUST 仅依赖 `node:*` 内置模块。
- 脚本 MUST 在非 TTY 管道与后台任务下安全输出；禁止在非 TTY 自动化流程中使用周期性全表刷新模式（如 `gh pr checks --watch`、`gh run watch`）。
- 轮询脚本 MUST 按以下规则输出单行信息：启动时输出 1 行等待说明（含目标标识与轮询间隔）；观测状态变化时输出 1 行状态摘要；状态未变化周期输出 0 行；到达终态或连续查询失败超限时输出最终结论与链接或错误原因。安装、打包等冗长子命令 SHOULD 将详细日志写入隔离日志文件，正常执行仅输出阶段行，失败时输出关键错误或日志尾部。

理由：保障跨平台零编译脚本执行，避免非 TTY 自动化与后台任务输出噪声污染会话上下文。

### VIII. 工具变更性能与引用稳定

在会话作用域注册工具影子、调整工具限制或包装工具定义的能力 MUST 满足：

- 事件合批：在会话作用域监听 `tools/change` 时合批刷新，同一批事件中每项能力最多全量同步一次，同步次数与事件数无关。
- 自写入屏蔽：注册、释放影子与调整限制在自写入屏蔽区间内执行，由此产生的事件不触发任何能力重同步。
- 引用稳定：底层工具定义与影子选项未变化时，重同步后复用同一影子对象；根注册表的包装对象按底层对象引用缓存。
- 快照完整：影子读取或包装的宿主字段全部列入源快照，字段变化时重建影子。
- 原始定义：通过宿主底层注册接口读取原始工具定义。
- 验证覆盖：新增受管工具或包装字段时，同步补充引用稳定单测与隔离真机回归验证。

理由：避免会话级工具变更触发事件风暴，并防止工具对象引用漂移导致宿主 `unknown tool` 校验失败。

## Governance

优先级从高到低：1. 用户的明确要求；2. 本宪章；3. `AGENTS.md` 与其他文档。

- 用户要求与宪章冲突时，Agent MUST 先指出冲突条款及影响，再按用户要求执行，并在 `plan.md` 的 Complexity Tracking 记录理由。
- 本宪章与其他文档冲突时以本宪章为准，并同步修正对应文档。
- 修订通过 `/speckit-constitution` 进行，按语义化规则递增版本：
  - MAJOR：删除、重组或重新定义原则。
  - MINOR：新增原则或实质扩展。
  - PATCH：措辞澄清或排版微调。
- Spec Kit 各阶段（`specify`、`plan`、`tasks`、`analyze`、`converge`、`implement`、`worktree-finish`）按各自 skill 清单执行，并逐条核对本宪章及受影响包的 `packages/<pkg>/AGENTS.md`。

**Version**: 7.1.0 | **Ratified**: 2026-11-17 | **Last Amended**: 2027-01-01
