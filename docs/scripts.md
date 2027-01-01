# 脚本环境与清单

仓库全部自动化脚本采用可擦除语法 TypeScript（`.ts`），由 Node.js >= 24.9.0 原生直接运行。

## 运行与类型检查环境

- 脚本类型检查由根 `tsconfig.scripts.json` 承担，开启 `erasableSyntaxOnly` 与 `nodenext` 模块解析，覆盖 `scripts/`、`.specify/scripts/`、`.agents/skills/*/scripts/`、`packages/*/rdt/`、`packages/*/tsdown.config.ts`、`packages/*/vitest.config.ts` 与根 `vitest.config.ts`。
- `.specify/scripts/`、`scripts/` 与 `.agents/skills/release/scripts/` 仅依赖 Node 内置模块（`node:*`），无需编译步骤。
- 统一调用形式为 `node <仓库相对路径>.ts`，兼容 Windows PowerShell、CMD、Git Bash、macOS 与 Linux。

## Worktree 与 PR 轮询脚本

位于 `.specify/scripts/`，默认配置位于 `.specify/worktree-config.yml`：

| 脚本 | 职责 |
| --- | --- |
| `proc-lib.ts` | 跨平台子进程调用、测试桩兼容与输出辅助 |
| `spec-number-lib.ts` | 编号解析、slug 清洗与同号分支匹配 |
| `pr-poll-lib.ts` | PR 轮询基线、反馈比对、rollup 分类与 9 类终态判定器 |
| `check-spec-number.ts` | 交付前的编号唯一性校验 |
| `create-worktree.ts` | 同步主工作区、占号并创建 worktree |
| `sync-main.ts` | 主工作区 `main` 同步 |
| `sync-baseline.ts` | 将 `origin/main` 合入当前分支 |
| `finish-worktree.ts` | 清理 worktree 与分支 |
| `wait-pr-checks.ts` | 克制输出等待 PR CI 检查完成，并监测冲突、落后基线、Draft、关闭、基线不匹配与评审反馈 |
| `wait-pr-merge.ts` | 克制输出等待 PR 合并，并监测关闭、冲突、落后基线、CI 失败、Draft、规则阻断、基线不匹配与评审反馈 |

## 发布与受影响包脚本

位于 `scripts/` 与 `.agents/skills/release/scripts/`：

| 脚本 | 职责 |
| --- | --- |
| `scripts/affected.ts` | 按变更路径与 workspace 依赖图计算受影响包清单（含删包全仓兜底与包路径解析）并生成 GitHub Step Summary，供本地与 `.github/workflows/ci.yml` 矩阵调度使用 |
| `scripts/add-changeset.ts` | 非交互式生成 `.changeset/<slug>.md`（`pnpm changeset:add`），校验公开包名与升级级别 |
| `scripts/changeset-publish.ts` | Changesets 拓扑批量发布入口（`pnpm release:publish`），过滤已上线版本、逐包校验打包、断言无未解析协议并经 OIDC 发布至 npm |
| `scripts/publish-guard.ts` | 查询 npm registry 是否已存在目标包的 `name@version`，供 `scripts/changeset-publish.ts` 跳过重复发布 |
| `.agents/skills/release/scripts/wait-ci-run.ts` | 发版后克制输出轮询 GitHub Actions workflow 运行结果 |
| `.agents/skills/release/scripts/wait-npm-version.ts` | 发版后克制输出轮询 npm registry 目标版本上线状态（通过 `--pkg` 指定子包） |

## 隔离真机测试脚本

- 共享底座位于 `.agents/skills/real-device-test/scripts/`：
  - `rdt-lib.ts`：四重隔离路径、状态文件读写、锁版本解析与清理校验公共库
  - `plugin-ops.ts`：插件安装、停启用与 `cordis.patch.yml` 维护封装
  - `session-ops.ts`：隔离会话创建、消息发送、轮询与断言辅助
  - `browser-ops.ts`：Playwright 浏览器启动、控制台监控、截图与页面交互封装
  - `mock-directive.ts` / `mock-provider.ts`：确定性内联指令解析与模拟模型服务
  - `setup-env.ts`：按 `--pkg <short-name>` 搭建四重隔离宿主环境
  - `register-workspace.ts`：为隔离 profile 注册测试工作区
  - `run-test.ts` / `gui-up.ts` / `sync-mock.ts` / `browser-test.ts` / `gui-down.ts`：后端测试调度、隔离 GUI 启停、mock 模型热重载与浏览器端到端调度
- 各插件包在 `packages/<dir>/rdt/` 维护包专属入口与辅助脚本：`env-config.ts`、`run-test.ts`、`browser-test.ts`，以及按需配置的 `mock-provider.ts`（`practical-tool-bundle`、`lark-bridge`）与 `test-mcp-server.ts`（`better-mcp`）。
