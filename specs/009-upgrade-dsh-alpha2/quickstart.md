# Quickstart: 升级 DSH 版本到 0.4.1-alpha.2

## Prerequisites

- Node.js >= 24.9.0
- pnpm 11.7.0
- 位于工作树 `chore/009-upgrade-dsh-alpha2`

## Verification Steps

1. 校验 peer 依赖与锁文件去重：

```bash
pnpm peers check
pnpm dedupe --check
```

预期：两个命令均以退出码 `0` 结束，无未满足 peer 依赖，无多版本 `@deepseek-ai/*` 依赖。

2. 执行全仓质量门禁（根脚本/测试 + 全部 6 个包的 typecheck、lint、单测、压缩构建与 `test:dist`）：

```bash
pnpm full-check
```

预期：退出码 `0`，包含 `tests/dependency-versions.test.ts`、`tests/package-agents-docs.test.ts`、`packages/practical-tool-bundle/tests/fiber-settle.test.ts` 与全部 6 个包的 `test:dist` 通过。

3. 检查代码格式：

```bash
pnpm format
git status --short
```

预期：无未格式化文件与未追踪临时文件。

4. （隔离真机测试，目标版本 `@deepseek-ai/dsh@0.4.1-alpha.2`）按需对受影响包执行：

```bash
node .agents/skills/real-device-test/scripts/setup-env.ts --pkg <pkg> --json
```

预期：各包在 `@deepseek-ai/dsh@0.4.1-alpha.2` 隔离环境中完成装载、热重载与核心用例回归。
