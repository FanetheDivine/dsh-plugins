# Quickstart: 验证 `.dsh/` 重命名为 `.agents/`

## 前置条件

- Node.js >= 24.9.0，pnpm 11
- 当前位于功能 worktree 根目录（`chore/001-rename-dsh-to-agents`）

## 验证步骤

### 1. 核对目录迁移与 Git 可执行权限位

```sh
git ls-files .dsh
git ls-files --stage .agents | grep '^100755'
```

预期结果：
- `git ls-files .dsh` 输出为空。
- `.agents/skills/` 下共 28 个受跟踪文件，其中 8 个 CLI 脚本权限位均为 `100755`。

### 2. 核对全仓残留 `.dsh` 引用审计

```sh
git grep -n -E '\.dsh([^a-zA-Z0-9_-]|$)'
```

预期结果：
- 仅剩两类合法引用：
  1. 宿主机用户主目录 `~/.dsh`（`rdt-lib.ts`、`register-workspace.ts`、`tests/rdt-isolation.test.ts`、`packages/lark-bridge/src/`、`packages/practical-tool-bundle/src/restart/` 及各文档/pitfalls 中的 `~/.dsh` 说明）。
  2. `packages/practical-tool-bundle/src/claude-skills/provider.ts` 第 24 行的宿主技能优先级注释。
- 指向仓库 `.dsh/` 目录的匹配数为 0。

### 3. 验证 8 个 CLI 脚本 `--help` 输出

```sh
for f in \
  .agents/skills/real-device-test/scripts/setup-env.ts \
  .agents/skills/real-device-test/scripts/run-test.ts \
  .agents/skills/real-device-test/scripts/browser-test.ts \
  .agents/skills/real-device-test/scripts/gui-up.ts \
  .agents/skills/real-device-test/scripts/gui-down.ts \
  .agents/skills/real-device-test/scripts/register-workspace.ts \
  .agents/skills/release/scripts/wait-ci-run.ts \
  .agents/skills/release/scripts/wait-npm-version.ts; do
  node "$f" --help
done
```

预期结果：
- 8 条命令均以退出码 0 结束。
- 输出的用法路径均以 `node .agents/skills/` 开头，不含 `.dsh/skills/`。

### 4. 运行全仓质量门禁

```sh
pnpm full-check
```

预期结果：
- `pnpm check:root`（含 `tsconfig.scripts.json`、`tsconfig.test.json`、`biome check`、`vitest run`）与全部 6 个包的 `full-check`（含 `package-pack` 回归测试）均以退出码 0 通过。
