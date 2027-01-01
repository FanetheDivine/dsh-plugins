# Quickstart: 加深 skill-folder 侧边栏快捷按钮图标颜色

## 前置条件

- Node.js >= 24、pnpm、本机已安装 Chrome。
- 当前位于工作树 `worktrees/007-skill-folder-icon-color`。

## 1. 全量检查与构建

```sh
pnpm --filter dsh-plugin-skill-folder full-check
```

预期结果：退出码为 0，`typecheck`、`lint`、`test:code`、`build` 与 `test:dist`（含 `dist-freshness` 和 `package-pack`）全部通过。

## 2. 隔离真机验证

```sh
node .agents/skills/real-device-test/scripts/setup-env.ts --pkg skill-folder --json
node .agents/skills/real-device-test/scripts/run-test.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/browser-test.ts --profile <PROFILE>
```

预期结果：

1. `run-test.ts` 与 `browser-test.ts` 均以退出码 0 通过，控制台零报错。
2. `browser-results.json` 中 `C0` 用例确认：
   - 浅色主题下 `[data-skill-folder-sidebar-action]` 计算 `color` 等于 `--dsw-alias-menu-icon` 解析色，且亮度低于 `--dsw-alias-label-secondary` 解析色。
   - 深色主题下 `[data-skill-folder-sidebar-action]` 计算 `color` 等于深色 `--dsw-alias-menu-icon` 解析色，与浅色不同。
3. 查看 `<profileDir>/shots/c0-sidebar-expanded.png`、`c0-sidebar-rail.png` 与 `c0-sidebar-dark-switched.png` 确认图标清晰度与布局。

## 3. 验收后清理

用户完成隔离 GUI 审查后运行：

```sh
node .agents/skills/real-device-test/scripts/gui-down.ts --profile <PROFILE> --clean
```
