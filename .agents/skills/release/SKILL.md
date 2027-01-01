---
name: release
description: 通过 Changesets 检查待发布插件包状态、触发 Version Packages PR 校验并跟踪 publish.yml 批量 OIDC 发版与 npm 上线结果。
disable-model-invocation: true
---

# release

本仓库使用 Changesets（`.changeset/`）与 `.github/workflows/publish.yml` 批量管理并发布公开插件包（不创建 git tag 与 GitHub Release，私有包 `dsh-plugin-template` 自动忽略）。

## 1. 查看待发布状态

```sh
git pull
pnpm install --frozen-lockfile
pnpm changeset status
```

- 如有需要补充的新变更声明（支持一次声明多个包，禁止传私有包）：

  ```sh
  node scripts/add-changeset.ts --pkg <短名|包名>:<patch|minor|major> --summary "<变更说明>"
  ```

  变更须通过 PR 合入 `main`，由 `publish.yml` 自动更新 `Version Packages` PR。

## 2. 触发校验并合并 `Version Packages` PR

1. 查找由 `changesets/action` 维护的 `Version Packages` PR（标题 `chore(release): version packages`）：

   ```sh
   gh pr list --base main --search "chore(release): version packages" --json number,url,statusCheckRollup
   ```

2. 若该 PR 尚未触发 `CI` 检查（`GITHUB_TOKEN` 创建的 PR 不会自动触发 `pull_request` 工作流），关闭并重开该 PR 触发校验，再等待 CI 通过：

   ```sh
   gh pr close <pr-number> && gh pr reopen <pr-number>
   node .specify/scripts/wait-pr-checks.ts --base-branch main "<pr-number>"
   ```

3. CI 通过后，请用户审阅并合并该 PR 至 `main`（除非用户明确指示自行合并）。合并后 `.github/workflows/publish.yml` 按依赖拓扑顺序（先 `dsh-plugin-meta-tools` 后 `dsh-plugin-lark-bridge`）逐包执行 `full-check`、`pnpm pack` 协议校验与 OIDC `npm publish`。

## 3. 跟踪 CI 与 npm 真正可见

PR 合并仅代表版本号进入 `main` 并触发 `publish.yml`，必须依次确认两段异步完成：

1. 轮询 `publish.yml` 运行结果：

   ```sh
   gh run list --workflow publish.yml --limit 3
   node .agents/skills/release/scripts/wait-ci-run.ts <run-id>
   ```

2. 同步 `main` 后，逐个轮询 npm registry 确认新版本已对外可见（npm 异步处理通常需 10 秒至 2 分钟，务必传入 `--pkg <pkg>`）：

   ```sh
   git pull
   node .agents/skills/release/scripts/wait-npm-version.ts --pkg <pkg> --timeout 180
   ```

3. 向用户汇报：
   - 本次发布的包名与新版本号。
   - `publish.yml` 运行结果与链接。
   - 各包 npm 版本核对结果。

## 失败处理

| 现象 | 处理 |
| --- | --- |
| `changesets/action` 报无权创建 PR | 在 GitHub 仓库 `Settings -> Actions -> General -> Workflow permissions` 开启 `Allow GitHub Actions to create and approve pull requests` 后重跑 `publish.yml` |
| CI 的 publish 失败（报 OIDC / Trusted Publishing / E404 鉴权错误） | 检查该包在 npmjs.com 的 Trusted Publisher 绑定是否为仓库 `FanetheDivine/dsh-plugins`、工作流 `publish.yml` 且 Environment 留空；首次发布步骤见 [development.md](../../../docs/development.md#首次配置-npm-trusted-publishing) |
| 多包发布中途部分成功、后续失败 | 修复问题或直接重跑 `publish.yml`（或触发 `workflow_dispatch`）；已上线版本会由 `scripts/publish-guard.ts` 自动跳过，仅续发剩余包 |
| npm 版本轮询超时 | 报告脚本输出的最后观测版本，请用户确认 npm 发布结果 |
