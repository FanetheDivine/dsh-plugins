# 脚本规范与维护

仓库全部脚本与 skill 命令片段统一采用原生 TypeScript 编写并保持克制输出。范围包括 `.specify/scripts/`、`scripts/`、`.agents/skills/*/scripts/` 与 `.agents/skills/*/SKILL.md`。顶层原则见[宪章](../.specify/constitution.md)原则 VII。

## 实现规范

- 仓库要求 Node.js >= 24，`package.json` 声明 `>=24.9.0`。全部脚本 MUST 使用 `.ts` 格式的可擦除语法 TypeScript，由 Node 原生直接运行。
- 文档、skill 与脚本帮助/输出中的调用示例 MUST 统一写作 `node <仓库相对路径>.ts`，例如 `node .specify/scripts/sync-main.ts --json`，保证在 PowerShell、CMD、Git Bash、macOS 与 Linux 下一致可执行。
- 可独立执行的 CLI 脚本 MUST 包含 `#!/usr/bin/env node` 首行、LF 行尾与 Git 索引 `100755` 可执行位，并提供 `-h` / `--help` 用法说明。
- 全部脚本 MUST 纳入 `pnpm typecheck` 与 `pnpm lint` 质量门禁。`tsconfig.scripts.json` 开启 `erasableSyntaxOnly` 与 `nodenext` 模块解析，静态拦截不可擦除语法与不兼容 Node 原生 ESM 的导入写法。
- `.specify/scripts/`、`scripts/` 与 `.agents/skills/release/scripts/` MUST 仅依赖 `node:*` 内置模块。

## 输出克制

- 脚本 MUST 在非 TTY 管道与后台任务下安全输出。
- 禁止在非 TTY 自动化流程中使用周期性全表刷新模式，例如 `gh pr checks --watch` 与 `gh run watch`。
- 轮询脚本 MUST 按以下规则输出单行信息：
  - 启动时输出 1 行等待说明，包含目标标识与轮询间隔。
  - 观测状态变化时输出 1 行状态摘要。
  - 状态未变化周期输出 0 行。
  - 到达终态或连续查询失败超限时输出最终结论与链接或错误原因。
- 安装、打包等冗长子命令 SHOULD 将详细日志写入隔离日志文件，正常执行仅输出阶段行，失败时输出关键错误或日志尾部。

## Worktree 与轮询脚本清单

位于 `.specify/scripts/`，配置在 `.specify/worktree-config.yml`：

| 脚本 | 职责 |
| --- | --- |
| `proc-lib.ts` | 跨平台子进程调用、测试桩兼容与输出辅助 |
| `spec-number-lib.ts` | 编号解析、slug 清洗与同号分支匹配 |
| `pr-poll-lib.ts` | PR 轮询基线、反馈比对、rollup 分类与 9 类终态判定器 |
| `check-spec-number.ts` | 交付前的编号唯一性校验 |
| `create-worktree.ts` | 同步主工作区、占号并创建 worktree |
| `sync-main.ts` | 主工作区 `main` 同步 |
| `sync-baseline.ts` | 把 `origin/main` 合入当前分支 |
| `finish-worktree.ts` | 清理 worktree 与分支 |
| `wait-pr-checks.ts` | 克制输出等待 PR CI 检查完成，并监测冲突、落后基线、Draft、关闭、基线不匹配与评审反馈 |
| `wait-pr-merge.ts` | 克制输出等待 PR 合并，并监测关闭、冲突、落后基线、CI 失败、Draft、规则阻断、基线不匹配与评审反馈 |

## 发布、受影响检测与真机测试脚本

- `scripts/affected.ts`：按变更路径与 workspace 依赖图计算受影响包清单，供本地与 `.github/workflows/ci.yml` 矩阵调度使用。
- `scripts/release-package.ts`：单包发布入口（`pnpm release -- <pkg> [patch|minor|major]`），校验上游依赖与目标包、升级版本、归档该包 CHANGELOG 并推送 `<pkg-name>@<version>` tag。
- `scripts/release-archive.ts`：将目标包 `CHANGELOG.md` 归档到 `packages/<pkg>/changelogs/CHANGE.<version>.md` 并重置模板。
- `scripts/publish-guard.ts`：查询 npm registry 是否已存在目标包的 `name@version`，供 `.github/workflows/publish.yml` 跳过重复发布。
- `.agents/skills/release/scripts/`：`wait-ci-run.ts` 与 `wait-npm-version.ts`（支持 `--pkg`），用于发版后跟踪 CI 与 npm 上线版本。
- `.agents/skills/real-device-test/scripts/`：`rdt-lib.ts`、`plugin-ops.ts`、`session-ops.ts`、`setup-env.ts`、`register-workspace.ts`、`mock-directive.ts`、`mock-provider.ts`、`run-test.ts`、`gui-up.ts`、`browser-test.ts`、`gui-down.ts`，全仓统一隔离环境搭建、插件安装、GUI 启停与会话操作；各包在 `packages/<pkg>/rdt/` 维护 `env-config.ts`、`run-test.ts` 与 `browser-test.ts`。
