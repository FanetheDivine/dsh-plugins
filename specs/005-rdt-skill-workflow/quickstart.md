# Quickstart: 实机测试 Skill 交付、复用与后台测试优化

## 前置条件

- 已完成 `pnpm install`（Node.js >= 24.9.0）。
- 本机已安装 Chrome。

## 单元与全仓质量门禁

```sh
pnpm full-check
```

预期：`tests/rdt-isolation.test.ts`、`tests/package-agents-docs.test.ts`、`tsconfig.scripts.json` 类型检查、Biome 检查与各包检查全部通过。

## 隔离真机验证

```sh
node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json
node .agents/skills/real-device-test/scripts/run-test.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE>
```

1. 验证 `rdt-mock` 独立热重载（不重启 GUI）：

```sh
node .agents/skills/real-device-test/scripts/sync-mock.ts --profile <PROFILE>
```

预期：输出同步完成与原 `guiPid`、`guiUrl`，GUI 进程号未变化。

2. 后台启动浏览器真机测试并立即打开 `guiUrl`：

```sh
node .agents/skills/real-device-test/scripts/browser-test.ts --profile <PROFILE>
```

预期：
- `browser-results.json` 全部通过，零 FAIL。
- 隔离 GUI 侧栏保留 `C9` 目录/文件链接验证会话，点开后点击目录链接进入目录浏览 Tab、点击文件链接进入文件预览 Tab。
- 在任意会话输入框粘贴以下 15 秒等待命令（Windows `pwsh`）：
  `MOCK_TOOL:pwsh {"command":"Start-Sleep -Seconds 15"}`
  （POSIX / Bash 使用 `MOCK_TOOL:bash {"command":"sleep 15"}`）
  发送后中途点击「停止生成」，空闲状态下发送按钮显示继续三角，点击后触发继续生成。

## 清理

审查完成后执行：

```sh
node .agents/skills/real-device-test/scripts/gui-down.ts --profile <PROFILE> --clean
```
