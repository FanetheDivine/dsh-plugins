# Quickstart: lark-bridge 会话接管入口与视觉标识

## 前置条件

- Node.js >= 24.9.0，仓库依赖已通过 `pnpm install` 安装。
- 本机安装 Chrome，供隔离真机浏览器测试使用。
- 版本锁定为 `pnpm-workspace.yaml` 中的 `@deepseek-ai/dsh` catalog 版本。

## 本地检查

```sh
pnpm --filter dsh-plugin-lark-bridge check
pnpm --filter dsh-plugin-lark-bridge full-check
```

通过标准：

- 单位测试覆盖变化日志、服务动作、路由契约、注入器与客户端控制器。
- `dist/` 产物新鲜且压缩构建通过。

## 隔离真机验证

1. 搭建隔离环境：

   ```sh
   node .agents/skills/real-device-test/scripts/setup-env.ts --pkg lark-bridge --json
   ```

2. 运行后端用例：

   ```sh
   node .agents/skills/real-device-test/scripts/run-test.ts --profile <PROFILE>
   ```

3. 启动隔离 GUI：

   ```sh
   node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE>
   ```

4. 后台运行浏览器用例：

   ```sh
   node .agents/skills/real-device-test/scripts/browser-test.ts --profile <PROFILE>
   ```

5. 在隔离 GUI 中验证：
   - 右击未接管会话或打开会话头部更多菜单，选择「接管会话」，侧栏会话名变为蓝色加粗。
   - 再次打开菜单选择「取消接管」，标题样式恢复默认。
   - 输入 `/` 确认 `/manage` 命令名称为「接管」、描述为「由调度会话接管此会话，或取消接管」，执行 `/manage` 验证可在未接管与已接管状态间切换。
   - 调度会话空闲时执行界面接管或取消接管，确认不产生新轮次，下一次运行前收到 `<session_change>` 日志。
   - 停用 `lark-super-agent` 行后刷新页面，确认菜单动作、`/manage` 命令与标题样式消失。

6. 完成后清理隔离环境：

   ```sh
   node .agents/skills/real-device-test/scripts/gui-down.ts --profile <PROFILE> --clean
   ```
