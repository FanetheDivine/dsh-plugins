# Quickstart: 侧栏图标统一提示行为

## 前置条件

- 在当前 worktree 根目录执行 `pnpm i`。
- Node.js >= 24.9.0。
- 本机已安装 Chrome，用于隔离真机浏览器用例。

## 1. 包级质量门禁

```sh
pnpm --filter dsh-plugin-better-mcp full-check
pnpm --filter dsh-plugin-skill-folder full-check
pnpm --filter dsh-plugin-practical-tool-bundle full-check
```

预期：三个包的类型检查、Biome、单元测试、构建与打包校验全部通过。

## 2. 隔离真机验证

依次对三个包搭建独立隔离环境。每个包保存好自己的 `profile` 与 `stateFile`：

```sh
node .agents/skills/real-device-test/scripts/setup-env.ts --pkg better-mcp --json
node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/browser-test.ts --profile <PROFILE>

node .agents/skills/real-device-test/scripts/setup-env.ts --pkg skill-folder --json
node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/browser-test.ts --profile <PROFILE>

node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json
node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/browser-test.ts --profile <PROFILE>
```

预期：

- `better-mcp` 的 C1 通过：侧栏按钮无 `title` 属性，悬停立即显示与 `aria-label` 一致的 Tooltip，展开时位于上方、窄栏时位于右侧。
- `skill-folder` 的 C0 通过：悬停与聚焦立即显示 Tooltip，展开时位于上方、窄栏时位于右侧。
- `practical-tool-bundle` 的 C1/C2/C3/E6 通过：重启与清理按钮无原生 `title`，图标无 SVG `<title>`，悬停立即显示 Tooltip，窄栏时位于右侧且底部动作区纵向排列；关闭重启按钮后清理按钮仍保持窄栏排列。
- 各包浏览器用例结束时控制台与页面报错为 0。

验证完成后停止隔离 GUI：

```sh
node .agents/skills/real-device-test/scripts/gui-down.ts --profile <PROFILE> --clean
```

## 3. Changeset 校验

```sh
node scripts/add-changeset.ts --pkg better-mcp:patch --pkg skill-folder:patch --pkg practical-tool-bundle:patch --summary "统一侧栏图标提示为立即显示的宿主 Tooltip"
pnpm changeset status
```

预期：生成一条包含三个公开插件包的 patch changeset。

## 人工审查要点

在隔离 GUI 中依次检查 4 个左侧栏底部图标：

1. 展开侧栏，悬停或键盘聚焦图标，Tooltip 立即出现在图标上方，文案与无障碍名称一致。
2. 收起为窄栏，悬停或聚焦图标，Tooltip 立即出现在图标右侧，底部图标纵向居中排列。
3. 悬停保持数秒，只出现一个宿主 Tooltip，不出现浏览器原生提示。
4. 切换中英文语言后，提示文案随当前语言更新。
