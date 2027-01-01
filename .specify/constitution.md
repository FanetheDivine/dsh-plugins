# dsh-plugins Monorepo Constitution

## Core Principles

### I. 宿主依赖版本

全仓全部 `@deepseek-ai/*` 依赖及其传递 peer 依赖 MUST 通过根 `pnpm-workspace.yaml` 的 `catalog:` 统一管理，并以同版本 `@deepseek-ai/dsh` 为准：

- `packages/*/package.json` 的 `dependencies`、`devDependencies` 与 `optionalDependencies` 中的 `@deepseek-ai/dsh-*` MUST 引用 `catalog:`，且 `catalog:` 中全部 `@deepseek-ai/dsh-*` 锁定为同一个确切版本。
- 声明 `peerDependencies` 时，`@deepseek-ai/dsh-*` MUST 使用 `>=<锁定版本>` 的兼容范围。
- cordis 子包与其他 `@deepseek-ai/*` 依赖（含 `cordis-plugin-include`、`cordis-plugin-group`、`cosmokit`、`schemastery` 等传递 peer 依赖）MUST 与目标版本 `@deepseek-ai/dsh` 保持一致；升级后 MUST 校验 `pnpm-lock.yaml` 中全部 `@deepseek-ai/*` 版本唯一且无未满足的 peer 依赖。
- 全部受 pnpm `minimumReleaseAge` 约束的直接与传递 `@deepseek-ai/*` 依赖 MUST 以 `<包名>@<版本>` 列入根 `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude`，且其中全部 `@deepseek-ai/dsh-*` 条目保持同一锁定版本并清理旧版本残留。
- 包间内部引用（如 `dsh-plugin-lark-bridge` 依赖 `dsh-plugin-meta-tools`）MUST 使用 `workspace:*`，发布前通过 `pnpm pack` 解析为确切版本号。

升级 `@deepseek-ai/dsh` 版本后 MUST 按[迁移指南](https://github.com/deepseek-ai/deepseek-harness/tree/main/docs/upgrade-guide)调整已废弃的 API：

- 处理旧版本之后到新版本为止每个版本的指南。
- 指南未给出替代 API 时，MUST 向用户确认处理方式：修改实现，或保留现状并在对应包的 `docs/known-risks.md` 记录废弃项、所在版本与指南链接。

升级 `@deepseek-ai/dsh` 版本时 MUST 对照目标版本的宿主公开 API 检查全仓各包实现：

- 检查范围覆盖宿主端与浏览器前端实现，包括自建工具函数、适配封装、兼容写法、类型定义与前端组件。
- 存在可直接改用宿主公开 API 的重复实现时，MUST 替换为直接调用宿主公开 API，并删除冗余实现及无用依赖。
- 替换目标 MUST 仅限宿主公开导出的 API 与服务，禁止引用宿主未公开的内部实现。

升级 `@deepseek-ai/dsh` 版本时 MUST 审查第三方包的外部化与内联配置：

- 宿主产物：核对各包 `tsdown.config.ts` 的 `neverBundle`、`alwaysBundle` 与 `package.json` 的依赖归属。
- 浏览器前端产物：对照目标版本宿主冻结模块表核对 `tsdown.config.ts` 的 `PLATFORM_MODULES`。
- 目标版本宿主已提供的包 MUST 保持 external；未提供且进入运行产物的第三方包 MUST 配置为内联。

理由：插件与宿主共享实例，单仓 `catalog:` 统一版本可一处升级全仓生效，避免跨仓库漂移与传递依赖多版本并存。

### II. 测试原则

全部测试分层、单元测试要求、自封闭约束、隔离真机验证与发布回归规则 MUST 遵循 [testing.md](../docs/testing.md)。

### III. 文档结构

全部文档归属、技术文档引用规则、README 规则、同步要求与代码注释规范 MUST 遵循 [documentation.md](../docs/documentation.md)。包专属规则保存在对应包的 `packages/<pkg>/AGENTS.md` 或 `packages/<pkg>/docs/`。

### IV. 质量门禁

- 日常局部验证使用 `pnpm --filter <pkg> check` 或根级 `pnpm check:root`。
- 交付与合并前 MUST 通过受影响包及上游依赖的 `full-check`（根级改动通过全仓 `pnpm full-check`），与 CI 保持一致。
- 打包产物约定：除 `dsh-plugin-meta-tools` 保留 `.d.ts` 供其他插件引用外，其余插件包 `build` MUST 开启 `tsdown --minify` 且不在 `dist/` 中输出 `.d.ts` / `.d.ts.map`；`dev` 保持未压缩；全仓 `typecheck` 仍完整执行 `tsc` 类型检查。

理由：本地门禁与 CI 一致，源码与打包问题在提交前暴露；精简终端插件包体积。

### V. 公开引用

提交到 git 的全部跟踪文件 MUST 只引用公网 URL 或仓库内路径。范围涵盖代码、配置、文档、skill 与 `specs/`：

- 禁止本机绝对路径、指向仓库外的相对路径或依赖以及受限私有 URL。
- 允许 `<repo>` 占位符与 `http://127.0.0.1:<port>` 运行时说明。

### VI. 前端 UI 风格

涉及前端 UI 的变更 MUST 符合 DSH 原生视觉与交互风格：

- 调整与实现界面时 SHOULD 优先微调并复用宿主前端组件，包括 `@deepseek-ai/dsh-client-ui-primitives`、`@deepseek-ai/dsh-client-schema-form` 与 `--dsw-*` 主题令牌。
- 需偏离时 MUST 在 `plan.md` 的 Complexity Tracking 记录理由与对齐方式。

### VII. 脚本规范与输出克制

仓库全部脚本与 skill 命令片段的实现规范与输出克制要求 MUST 遵循 [scripts.md](../docs/scripts.md)。

### VIII. 工具变更性能与引用稳定

在会话作用域注册工具影子、调整工具限制或包装工具定义的能力 MUST 满足：

- 事件合批：在会话作用域监听 `tools/change` 时合批刷新，同一批事件中每项能力最多全量同步一次，同步次数与事件数无关。
- 自写入屏蔽：注册、释放影子与调整限制在自写入屏蔽区间内执行，由此产生的事件不触发任何能力重同步。
- 引用稳定：底层工具定义与影子选项未变化时，重同步后复用同一影子对象；根注册表的包装对象按底层对象引用缓存。
- 快照完整：影子读取或包装的宿主字段全部列入源快照，字段变化时重建影子。
- 原始定义：通过宿主底层注册接口读取原始工具定义。
- 验证覆盖：新增受管工具或包装字段时，同步补充引用稳定单测与隔离真机回归验证（`dsh-plugin-practical-tool-bundle` 通过 `src/tool-change-coordinator.ts`、`src/tool-shadow-reuse.ts` 落地，并覆盖真机用例 E1 与 E9）。

## Governance

优先级从高到低：1. 用户的明确要求；2. 本宪章；3. `AGENTS.md` 与其他文档。

- 用户要求与宪章冲突时，Agent MUST 先指出冲突条款及影响，再按用户要求执行，并在 `plan.md` 的 Complexity Tracking 记录理由。
- 本宪章与其他文档冲突时以本宪章为准，并同步修正对应文档。
- 修订通过 `/speckit-constitution` 进行，按语义化规则递增版本：
  - MAJOR：删除或重新定义原则。
  - MINOR：新增原则或实质扩展。
  - PATCH：结构拆分或措辞澄清。
- `/speckit-plan` 与 `/speckit-analyze` MUST 逐条核对本宪章、对应子包 `AGENTS.md` 与链接细则文档。

Spec 阶段门禁：

| 阶段 | 强制检查项 |
| --- | --- |
| `specify` / `clarify` | 标明涉及的包；验收场景区分 `[Unit: Function I/O]` 与 `[Real-Device: DSH]`；需求符合原则 II |
| `plan` | 逐条核对原则 II、VII、VIII 与受影响包 `AGENTS.md`；列出函数边界清单与隔离真机场景 |
| `tasks` | 行为变更 Story 绑定函数边界单测；涉及前端或通信时绑定隔离真机任务；收尾含对应包 `full-check` |
| `analyze` / `converge` | 对照原则 II、IV、VII、VIII 与受影响包 `AGENTS.md` 审查测试与脚本；违规或缺失验证判 `CRITICAL` |
| `implement` | 单测随实现同步完成；受影响包 `full-check` 退出码为 0；涉及前端或通信时完成隔离真机验证 |
| `worktree-finish` | 交付前通过受影响范围 `full-check`；涉及前端或通信时确认隔离真机结论 |

**Version**: 6.0.0 | **Ratified**: 2026-11-17 | **Last Amended**: 2027-01-01
