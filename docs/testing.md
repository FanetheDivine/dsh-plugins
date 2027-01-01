# 测试规范

测试按资源代价分为三层，全部测试 MUST 满足自封闭约束。顶层原则见[宪章](../.specify/constitution.md)原则 II。

## 测试分层

| 层级 | 名称 | 入口 | 覆盖范围 |
| --- | --- | --- | --- |
| Small | 单元测试 | `pnpm test:code` | 插件后端与前端纯逻辑、`dependency-versions`、仓库脚本高风险纯逻辑函数 |
| Medium | 本地隔离集成 | `pnpm test:dist` 与按需隔离演练 | `npm pack` 发布防线与产物新鲜度；工作流与发布脚本命令级行为在变更时按对应 spec 的 `quickstart.md` 演练 |
| Large | 真机端到端 | [real-device-test](../.agents/skills/real-device-test/SKILL.md) | 真实 DSH 宿主装载、对话链路、前端 UI 交互与浏览器控制台零报错 |

## 类型检查

- `tests/` 下的全部测试与支撑文件 MUST 纳入 `pnpm typecheck` 与 `pnpm lint` 质量门禁。
- 测试类型检查由 `tsconfig.test.json` 独立承担，继承 `tsconfig.base.json` 的严格规则，配置 ES2024、Node 类型与 `bundler` 模块解析。
- `tsconfig.test.json` 允许完整的 TypeScript 语法，以兼容 `tests/support/primitives.ts` 直接导入宿主包 `.ts` 源码。

## 单元测试要求

- 代码变更 MUST 同步维护对应测试。
- 用例 MUST 验证正常输出与边界处理，覆盖空值、非法输入、极值、冲突、重复调用与错误分支。
- 核心逻辑出错时，对应测试 MUST 失败。
- Small 层单测 MUST 在纯 Node 单进程中执行纯输入输出断言，通过显式依赖注入、参数传值或假时钟驱动。
- 禁止编写假 DOM、`renderToStaticMarkup` 静态 HTML 断言、假 HTTP 路由胶水、自指断言与测 mock 自身的用例。
- 禁止测试 `README.md`、静态文案、标点风格、CSS 源码字面值、提示词与配置默认值原文及历史已删功能名。

## 自封闭约束

适用于全部层级：

- 测试 MUST 脱离宿主机隐式状态确定性运行。
- 禁止依赖当前系统日期与时钟、时区与系统语言、本机绝对路径、用户主目录 `~/.dsh` 与 `~/.gitconfig` 以及外网响应。
- 禁止使用真实短延时控制时序。
- 禁止按系统或权限静默跳过断言。
- 使用隔离临时目录或本地子进程时，MUST 屏蔽宿主机全局配置并在每条用例结束后还原全部临时文件与全局状态。

## 真机验证约束

涉及前端 UI、用户交互、DOM、宿主装载或前后端 HTTP 通信的变更，MUST 执行隔离真机测试：

- 使用与 `package.json` 锁定版本一致的独立 `@deepseek-ai/dsh` 包。
- 使用独立 `DSH_HOME`，与本机 `~/.dsh` 隔离。
- 每次测试建立独立 profile 与独立 workspace，并支持多轮并发互不干扰。
- 测试工作区位于仓库与 worktree 之外。

## 发布回归与升级提醒

- `package-pack` 测试 MUST 结合全量产物新鲜度校验回归发布内容。
- 进包：`dist`、`cordis.patch.yml`、`locale/*.json`、`README.md` 与 `package.json` `exports` 声明资产。
- 排除：`src`、`tests`、`scripts`、`specs`、`.specify`、`.agents`。
- `dsh` 版本变更后 MUST 提醒用户执行隔离真机测试，并说明目标版本号。

## 测试文件清单

| 文件 | 覆盖内容 |
| --- | --- |
| `tests/plugin.test.ts` | `isRecord`、配置校验、热重载、demo 工具、`apply` 接线 |
| `tests/config-form.test.ts` | 配置页草稿、空白与非法布尔拒绝、保存、失败状态、恢复默认、放弃与卸载 |
| `tests/tool-schema.test.ts` | 全部已注册工具的声明为无损 JSON；手写声明与 zod 投影一致 |
| `tests/package-pack.test.ts` | Medium 产物测试：`npm pack --dry-run` 校验全量构建产物、exports 目标与进出包边界 |
| `tests/pack-report.test.ts` | `npm pack --json` 多形态报告解析与非法输入边界 |
| `tests/dependency-versions.test.ts` | `@deepseek-ai/dsh-*` 依赖锁定版本、可选 `peerDependencies` 下界与 `minimumReleaseAgeExclude` 校验 |
| `tests/dist-freshness.test.ts` | 基于单一事实源派生全量构建产物的缺失与过期边界判定 |
| `tests/pr-poll.test.ts` | PR 轮询 9 类终态优先级、bot 与空审批过滤、正文编辑检测与 `BLOCKED` 防误报 |
| `tests/script-utils.test.ts` | spec 编号解析与同号冲突判定、`release-archive` 显式日期归档计划 |
| `tests/rdt-isolation.test.ts` | 真机四重隔离路径重叠校验、安全清理根目录校验、锁定宿主版本与 GUI 日志解析 |
| `tests/rdt-mock-directive.test.ts` | 真机 mock 内联指令 `MOCK_TEXT:`、`MOCK_TOOL:`（单/多工具并行）、上下文隔离与响应规划边界 |
| `tests/helpers.ts` | 最小后端 `ctx` 桩、热重载引用与配置表单 scope 桩 |
| `tests/support/dist-freshness.ts` | 从 `tsdown.config.ts` 与 `package.json` `exports` 动态派生全量构建产物清单 |
| `tests/support/lossless-json.ts` | 按宿主规则校验无损 JSON，通过时返回深拷贝 |
| `tests/support/pack-report.ts` | 归一化 npm 11/12 的 `npm pack --json` 输出 |
| `tests/support/primitives.ts` | 为 `config-form.test.ts` 提供 `SettingsFormModel` 源码入口 |

纯文档流程变更不新增测试文件时，仍须运行质量门禁。专项验收步骤记录在对应 spec 的 `quickstart.md`。
