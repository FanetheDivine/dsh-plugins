# 测试架构

全仓测试按资源代价分为三层，根级与各子包各自维护对应测试套件。

## 测试分层

| 层级 | 名称 | 入口 | 覆盖范围 |
| --- | --- | --- | --- |
| Small | 单元测试 | `pnpm test:root`、`pnpm --filter <pkg> test:code` | 根级工具脚本与文档守护、依赖版本一致性、各插件后端与前端纯逻辑 |
| Medium | 本地隔离集成 | `pnpm --filter <pkg> test:dist` 与按需隔离演练 | 各包 `npm pack` 进出包边界与产物新鲜度；工作流与发布脚本命令级行为按对应 spec 的 `quickstart.md` 演练 |
| Large | 真机端到端 | `real-device-test` skill（`--pkg <short-name>`） | 真实 DSH 宿主四重隔离装载、工具注册、对话链路、前端 UI 交互与控制台零报错 |

## 类型检查配置

- 根级测试由根 `tsconfig.test.json` 检查，各插件包测试由 `packages/<dir>/tsconfig.test.json` 独立检查。
- 测试类型检查配置继承根 `tsconfig.base.json` 的严格规则，使用 `es2024`、`node` 类型与 `bundler` 模块解析，允许完整 TypeScript 语法以兼容测试支撑模块直接导入宿主包源码。
- 各包 `tests/` 下的测试与支撑文件同时纳入 `pnpm typecheck` 与 `pnpm lint`。

## 发布包进出边界

各插件包的 `tests/package-pack.test.ts` 结合产物新鲜度校验验证 `npm pack --dry-run --json` 报告：

- 进包资产：`dist/`、`cordis.patch.yml`、`locale/*.json`、`README.md`、`package.json` `exports` 声明资产，以及按包配置的 `icon.svg`、`rows/`、`assets/`。
- 排除内容：`src/`、`tests/`、`rdt/`、`docs/`、`scripts/`、`specs/`、`changelogs/`、`.specify/`、`.agents/`、`worktrees/`、`AGENTS.md`、`CHANGELOG.md`。

## 根级测试文件清单

| 文件 | 覆盖内容 |
| --- | --- |
| `tests/affected.test.ts` | 受影响包计算、workspace 反向依赖传导、删包全仓兜底、`.changeset/` 触发与 GitHub Step Summary 渲染 |
| `tests/dependency-versions.test.ts` | 根 `catalog:` 锁定版本、`packages/*` 引用一致性、`peerDependencies` 下界与 `minimumReleaseAgeExclude` 校验 |
| `tests/package-agents-docs.test.ts` | 全仓静态 Markdown 相对链接、严格单向层级、宪章解耦、子包索引完整性与过期版本防回退校验 |
| `tests/pr-poll.test.ts` | PR 轮询 9 类终态优先级、bot 与空审批过滤、正文编辑检测与 `BLOCKED` 防误报 |
| `tests/rdt-isolation.test.ts` | 真机四重隔离路径重叠校验、安全清理根目录校验、根 `catalog:` 锁定宿主版本解析与 GUI 日志解析 |
| `tests/rdt-mock-directive.test.ts` | 真机 mock 内联指令 `MOCK_TEXT:`、`MOCK_TOOL:`（单/多工具并行）、上下文隔离与响应规划边界 |
| `tests/release-scripts.test.ts` | 非交互式 `add-changeset`、拓扑批量发布排序/环检测/协议断言、`publish-guard` 幂等查询与 `wait-npm-version` 目标解析 |
| `tests/script-utils.test.ts` | Windows 参数转义（`proc-lib`）与 spec 编号解析、同号冲突判定（`spec-number-lib`） |

各插件包的专属测试文件位于对应子包的 `packages/<dir>/tests/`，通过 `pnpm --filter <pkg> check` 与 `pnpm --filter <pkg> full-check` 执行。
