# Quickstart: 隔离真机回归验收

## 前置条件

在 worktree 根目录执行：

```sh
pnpm check:root
pnpm --filter dsh-plugin-better-mcp full-check
pnpm --filter dsh-plugin-template full-check
pnpm --filter dsh-plugin-meta-tools full-check
```

## 逐包执行隔离真机测试

### 1. `better-mcp`

```sh
node .agents/skills/real-device-test/scripts/setup-env.ts --pkg better-mcp --json
node .agents/skills/real-device-test/scripts/run-test.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/browser-test.ts --profile <PROFILE>
```

预期：`RDT_DONE {"pass":6,"fail":0}` 与 `RDT_BROWSER_DONE {"pass":5,"fail":0}`。

### 2. `template`

```sh
node .agents/skills/real-device-test/scripts/setup-env.ts --pkg template --json
node .agents/skills/real-device-test/scripts/run-test.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/browser-test.ts --profile <PROFILE>
```

预期：`RDT_DONE {"pass":8,"fail":0}` 与 `RDT_BROWSER_DONE {"pass":6,"fail":0}`。

### 3. `meta-tools`

```sh
node .agents/skills/real-device-test/scripts/setup-env.ts --pkg meta-tools --json
node .agents/skills/real-device-test/scripts/run-test.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/browser-test.ts --profile <PROFILE>
```

预期：`RDT_DONE {"pass":7,"fail":0}` 与 `RDT_BROWSER_DONE {"pass":5,"fail":0}`。

## 审查结束后清理

```sh
node .agents/skills/real-device-test/scripts/gui-down.ts --profile <PROFILE> --clean
```
