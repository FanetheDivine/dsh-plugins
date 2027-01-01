# Quickstart: 右侧栏悬浮抽屉

## 前置条件

- 处于特性 worktree，依赖已安装。
- 本机已安装 Chrome。

## 步骤

1. 构建并检查目标包：

   ```sh
   pnpm --filter dsh-plugin-practical-tool-bundle... full-check
   ```

2. 搭建四重隔离环境：

   ```sh
   node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json
   ```

3. 启动隔离 GUI，沿用输出的 `profile`：

   ```sh
   node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE>
   ```

4. 打开 `guiUrl`，在同一工作区会话中确认：

   - 记录中间对话列宽度，展开右侧栏后宽度不变，右侧栏覆盖在对话区上。
   - 拖动右侧栏左边缘向左，面板变宽且中间列宽度不变。
   - 拖到最宽时面板左边缘与左侧栏右边缘对齐，左侧栏完整可见。
   - 展开并拖宽左侧栏，右侧栏即时收缩，不覆盖左侧栏。
   - 在「体验优化」配置面板关闭「右侧栏悬浮覆盖」并保存，右侧栏恢复挤压对话区的宿主表现；重新开启后恢复覆盖。
   - 关闭样式前页面无控制台报错。

5. 执行浏览器回归用例：

   ```sh
   node .agents/skills/real-device-test/scripts/browser-test.ts --profile <PROFILE>
   ```

## 预期结果

- `browser-test.ts` 全部通过并生成截图，新增用例覆盖覆盖布局、拖拽边界、左侧栏联动与开关热切换。
- 宿主全屏按钮与窄屏自动全屏保持覆盖整个视口的原表现。
