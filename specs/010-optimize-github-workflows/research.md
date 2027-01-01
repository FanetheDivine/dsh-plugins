# Research: 优化与加固 GitHub Actions 工作流

## Repository Findings

- `.github/workflows/ci.yml` 当前监听 `pull_request` 与 `workflow_dispatch`，包含 `detect`、`check-root`、`check-package` 与 `ci-status` 四个 job。
- `.github/workflows/ci.yml` 缺少顶层 `permissions`、`concurrency`、各 job 的 `timeout-minutes`、`push`（`main` 分支）与 `merge_group` 触发器，且 `detect` 未向 `$GITHUB_STEP_SUMMARY` 输出范围摘要。
- `.github/workflows/ci.yml` 的 `detect` job 固定使用 `origin/${{ github.base_ref || 'main' }}` 作为 `scripts/affected.ts --base` 参数；在 `push` 到 `main` 时 `origin/main` 与 `HEAD` 指向同一提交，直接比较会得到空变更集；在 `merge_group` 时应以 `github.event.merge_group.base_sha` 为基准。
- `.github/workflows/publish.yml` 监听 `dsh-plugin-*@*` tag 推送，使用 `actions/checkout@v4` 默认浅克隆（`fetch-depth: 1`），仅校验 tag 名称、非私有包与 `package.json` 版本一致，未校验 tag 指向的提交是否属于 `origin/main` 历史，也未配置 `timeout-minutes`。
- `scripts/affected.ts` 通过 `computeAffected` 解析变更路径与 workspace 反向依赖图；当 `packages/<dir>/` 下的目录不在当前 `workspacePackages` 列表中（例如整包被删除）时，代码直接跳过该路径，未置位 `runRoot` 或 `allPackages`。
- `tests/package-agents-docs.test.ts` 与全仓 Biome 检查归属于 `pnpm check:root`，因此 `docs/` 与根级 Markdown 变更保持触发 `runRoot: true` 是必要门禁，不可跳过。
- `package.json` 已声明 `"packageManager": "pnpm@11.7.0"`，`.github/workflows/ci.yml` 与 `.github/workflows/publish.yml` 当前在 `pnpm/action-setup@v4` 中另行硬编码 `version: 11.7.0`。
- `.specify/constitution.md` 原则 II、IV、V、VII 约束：根级脚本与测试变更须补齐纯函数单测并覆盖边界场景，通过全仓 `pnpm full-check`；`scripts/` 仅依赖 `node:*` 内置模块且使用可擦除语法 TypeScript；全部引用仅限公网 URL 与仓库相对路径。
- `docs/development.md` 的「CI 与发布」节与 `docs/scripts.md` 归属当前 CI/发布工作流与脚本职责说明，行为变化后需同步更新。
