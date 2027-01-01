# Quickstart: 侧栏目录文件资源打开重定向

## 前置条件

- 完成 `pnpm install`。
- 真机验证需要本机安装 Chrome，并能在仓库根目录运行真实设备脚本。

## 单元与构建验证

```sh
pnpm --filter dsh-plugin-practical-tool-bundle full-check
```

预期：类型检查、Biome、`test:code` 与 `build` 全部通过；新增单测覆盖目录改道、工作区根目录、复用聚焦、文件回退、远程跳过与卸载还原。

## 真机验证

```sh
node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json
node .agents/skills/real-device-test/scripts/run-test.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/browser-test.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/gui-down.ts --profile <PROFILE> --clean
```

预期：`results.json` 与 `browser-results.json` 全部通过；浏览器用例中点击目录路径链接后侧栏出现目录浏览 Tab，不出现无法加载的文本预览 Tab；重复点击只聚焦同一目录 Tab；点击文件链接仍按宿主文件预览打开。
