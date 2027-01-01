# Quickstart: 验证 GitHub Actions 工作流与 Changesets 接入

## 前置条件

- Node.js >= 24.9.0，pnpm 11.7.0。
- 在当前 feature worktree 根目录执行全部命令。

## 1. 校验 Changesets 配置与状态

```sh
pnpm changeset status
```

预期结果：退出码为 0，无配置解析错误，且不会包含私有包 `dsh-plugin-template`。

## 2. 演练非交互式新增 changeset（随后清理临时文件）

```sh
node scripts/add-changeset.ts --pkg meta-tools:patch --summary "Smoke test changeset" --name smoke-test-tmp
pnpm changeset status
```

预期结果：
- 生成 `.changeset/smoke-test-tmp.md`，frontmatter 包含 `"dsh-plugin-meta-tools": patch`。
- `pnpm changeset status` 显示 `dsh-plugin-meta-tools` 待升 `patch`，且下游 `dsh-plugin-lark-bridge` 自动联动为 `patch`。
- 验证完成后删除临时文件 `.changeset/smoke-test-tmp.md`。

## 3. 演练受影响范围计算与 Step Summary 输出

```sh
node scripts/affected.ts --files "packages/deleted-pkg/package.json" --json
node scripts/affected.ts --files "packages/meta-tools/src/index.ts" --event pull_request --base origin/main --summary-file /tmp/dsh-affected-summary.md --github-output
```

预期结果：
- 第一条命令输出 `"runRoot": true`、`"allPackages": true` 且 `packages` 包含全部 6 个现存 workspace 包。
- 第二条命令写出可读 Markdown 摘要，包含触发事件、基线、`check-root` 状态、受影响包（`lark-bridge`、`meta-tools`）与待发布 changeset 状态。

## 4. 演练批量发布脚本 `--dry-run` 帮助与拓扑校验

```sh
node scripts/changeset-publish.ts --help
node scripts/add-changeset.ts --help
```

预期结果：退出码为 0，输出清晰的跨平台 `node scripts/...ts` 用法说明。

## 5. 全仓质量门禁

```sh
pnpm full-check
```

预期结果：退出码为 0，依次通过 `pnpm check:root`（脚本与测试类型检查、全仓 Biome lint、根级全部单测含文档链接守护）以及全部 6 个包的 `full-check`（压缩构建、`test:code` 与 `test:dist`）。
