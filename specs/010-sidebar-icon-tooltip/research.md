# Research: 侧栏图标统一提示行为

## Repository Findings

- 宿主 `sidebar.footer.action` 槽位向每个注册项传入 `wide`，用于区分展开侧栏与 56px 窄栏；类型声明位于 `packages/better-mcp/node_modules/@deepseek-ai/dsh-client-ui-sidebar/src/client/contract/slots.ts`。
- 宿主 `@deepseek-ai/dsh-client-ui-primitives` 导出 `Tooltip`：`delayMs` 与 `focusDelayMs` 默认 `0`，`side` 默认 `right`，`portal` 将气泡挂到 `document.body`，`disabled` 在弹窗或面板打开时抑制气泡。
- 当前向左侧栏底部添加图标的入口共 4 个，分布在 3 个包：
  - `packages/better-mcp/src/client/index.tsx` 的 `SidebarButton` 使用原生 `title` 属性，未使用宿主 `Tooltip`；待鉴权时文案切换为 `sidebarNeedsAuth`。
  - `packages/skill-folder/src/client/sidebar-action.tsx` 使用宿主 `Tooltip`，但 `delayMs={500}`，`side` 按 `wide` 切换 `top` 与 `right`。
  - `packages/practical-tool-bundle/src/client/restart.tsx` 的 `RestartButton` 使用宿主 `Tooltip`，`side="top"` 固定，弹窗或遮罩打开时 `disabled`；`RestartIcon` 内部仍有 `<title>Restart</title>`。
  - `packages/practical-tool-bundle/src/client/sweeper.tsx` 的 `SweepButton` 使用宿主 `Tooltip`，`side="top"` 固定，面板打开时 `disabled`；未接收 `wide`。
- 4 个入口均保持 36×36 圆形按钮与 `aria-label`；`better-mcp`、`skill-folder`、`restart` 通过 `data-dsh-part="entry"` 与 `data-rail` 标记入口，并注入 `[data-sidebar-collapsed] [class*="footerActions"]:has(...[data-rail='rail'])` 纵向排列样式；`sweeper` 缺少入口包裹层与对应的窄栏纵向排列样式。
- `packages/better-mcp/tsdown.config.ts` 与 `packages/practical-tool-bundle/tsdown.config.ts` 的平台种子仅包含 `@deepseek-ai/dsh-client-ui-primitives`，不包含 `@deepseek-ai/dsh-client-ui-primitives/client`；`packages/skill-folder/tsdown.config.ts` 两者都包含。
- `packages/skill-folder/rdt/browser-test.ts` 已校验侧栏按钮不含原生 `title` 且悬停显示宿主 Tooltip；其他包的 RDT 使用 `aria-label` 定位侧栏按钮，未校验提示时机。
- 宪章原则 II 禁止假 DOM 与静态 HTML 测试，前端交互通过隔离真机测试验证；原则 VI 要求复用宿主前端组件与主题令牌。
- 相关文档归属：`packages/better-mcp/docs/how-it-works.md`、`packages/skill-folder/docs/how-it-works.md`、`packages/practical-tool-bundle/docs/how-it-works.md`。

## Technical Decisions

<!-- 待 /speckit-plan 补充 -->
