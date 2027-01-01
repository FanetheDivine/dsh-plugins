---
name: release
description: 在 monorepo 中发布单个插件包的新版本。
disable-model-invocation: true
---

# release

在 `main` 分支的主工作区执行。发布单个插件包 `<pkg>`：参数支持包目录短名（如 `lark-bridge`，对应目录 `packages/lark-bridge/`）或完整包名（如 `dsh-plugin-lark-bridge`）。下文中 `<dir>` 指目标包目录名，`<pkg-name>` 指其 `package.json` 的 `name`。

1. 同步代码：

   ```sh
   git pull
   pnpm i --frozen-lockfile
   ```

2. 确认 `packages/<dir>/CHANGELOG.md` 的 `# Changelog` 下存在待发布条目（可选 `## Unreleased` 副标题会在归档时自动剥离）。没有条目时停止，请用户补充；仅在用户明确允许空日志发布时使用 `--allow-empty-changelog`。
3. 运行单包发布脚本（默认 `patch`，可指定 `minor`、`major` 或具体版本号；需要仅本地提交打标而不推送时可附加 `--no-push`）：

   ```sh
   pnpm release -- <pkg> patch
   ```

   脚本依次完成：
   1. `pnpm --filter <pkg-name>... full-check`（校验上游依赖与目标包）。
   2. 升级 `packages/<dir>/package.json` 版本号。
   3. 把 `packages/<dir>/CHANGELOG.md` 归档到 `packages/<dir>/changelogs/CHANGE.<version>.md` 并重置为 `# Changelog`。
   4. 提交并打 `<pkg-name>@<version>` tag，推送 `main` 与该 tag 触发 `.github/workflows/publish.yml`。
4. 跟踪 CI：

   ```sh
   gh run list --workflow publish.yml --limit 3
   node .agents/skills/release/scripts/wait-ci-run.ts <run-id>
   ```

5. 等待 npm 上的版本与 `packages/<dir>/package.json` 一致（务必传入 `--pkg <pkg>`）：

   ```sh
   node .agents/skills/release/scripts/wait-npm-version.ts --pkg <pkg>
   ```

6. 向用户汇报：
   - 目标包名、新版本号与 tag（`<pkg-name>@<version>`）。
   - CI 结果与链接。
   - npm 版本核对结果。

## 失败处理

| 现象 | 处理 |
| --- | --- |
| `full-check` 失败 | 停止发布，报告错误。版本号尚未改动 |
| push 失败 | 报告错误，请用户确认远程权限后重试 `git push && git push origin <pkg-name>@<version>` |
| CI 的 publish 失败（报 OIDC / Trusted Publishing / E404 鉴权错误） | 检查该包在 npmjs.com 的 Trusted Publisher 绑定是否为仓库 `FanetheDivine/dsh-plugins`、工作流 `publish.yml` 且 Environment 留空；首次发布步骤见 [development.md](../../../docs/development.md#首次配置-npm-trusted-publishing) |
| CI 的 publish 因其他原因失败 | 报告失败作业日志与链接 |
| npm 版本轮询超时 | 报告脚本输出的最后观测版本，请用户确认 npm 发布结果 |
