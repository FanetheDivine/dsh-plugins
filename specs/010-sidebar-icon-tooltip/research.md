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

### Decision 1: 统一使用宿主 Tooltip 立即提示

- **Decision**: 4 个侧栏图标入口统一包裹宿主 `Tooltip`，显式设置 `delayMs={0}`、`focusDelayMs={0}`、`portal`，方向取 `side={wide ? 'top' : 'right'}`。
- **Rationale**: 宿主 `Tooltip` 已具备 0ms 延迟、焦点触发、门户渲染、视口适配与主题样式；显式配置让四个入口行为一致并可被真机断言。
- **Alternatives considered**: 自定义 CSS 提示需要重做定位、主题与无障碍逻辑；保留各入口现有延迟或不一致方向无法满足统一要求。

### Decision 2: 移除原生 title 与 SVG title

- **Decision**: 删除 `better-mcp` 侧栏按钮的 `title` 属性与 `restart` 图标内部的 `<title>Restart</title>`，无障碍名称统一由按钮 `aria-label` 提供。
- **Rationale**: 浏览器原生提示延迟出现且样式不受宿主控制，会与宿主 Tooltip 重叠；`aria-label` 已完整表达按钮用途。
- **Alternatives considered**: 保留 `title` 会让悬停时同时出现两层提示；删除 `aria-label` 会丢失无障碍名称。

### Decision 3: 统一入口包裹与窄栏纵向排列

- **Decision**: 4 个入口根节点统一标记 `data-dsh-part="entry"` 与 `data-rail={wide ? undefined : 'rail'}`，准入包裹层承载窄栏标记；窄栏纵向排列样式由每个入口注入同一条通用选择器规则 `[data-sidebar-collapsed] [class*="footerActions"]:has([data-dsh-part="entry"][data-rail="rail"])`。清理会话按钮补充 `wide` 参数与入口包裹层。
- **Rationale**: 任一插件单独启用时都能让底部动作区纵向排列，不依赖其他插件注入的样式；通用选择器避免样式与具体插件类名耦合。
- **Alternatives considered**: 新增跨包共享包会引入发布与依赖管理成本；各插件按自身类名写规则在只启用清理会话按钮时不会生效。

### Decision 4: 用隔离真机断言覆盖前端配置

- **Decision**: 不新增假 DOM 或静态源码断言单测，改为扩展三个包 `rdt/browser-test.ts` 的现有侧栏用例并同步 `rdt/cases.md`。
- **Rationale**: 遵循宪章原则 II；提示时机、方向、DOM 属性与窄栏布局只能在真实宿主与浏览器中可靠验证。
- **Alternatives considered**: 组件 props 单测需要假 DOM 或静态 HTML 断言，违反测试原则且无法覆盖真实渲染行为。

### Decision 5: 保持现有字典与依赖外置

- **Decision**: 复用各包现有 `sidebar.shortcut`、`title`、`sidebarNeedsAuth`、`action.label`、`restart.label` 等 `zh` / `en` 键；不新增依赖，`better-mcp` 与 `practical-tool-bundle` 从 `@deepseek-ai/dsh-client-ui-primitives` 根入口导入 `Tooltip`，`skill-folder` 保持 `/client` 入口。
- **Rationale**: 保持双语键集一致与现有构建平台种子匹配，避免意外内联宿主模块或修改锁文件。
- **Alternatives considered**: 新增提示文案键会造成三包字典与测试同步扩散；为 `/client` 新增平台种子需要调整构建配置，超出需求范围。
