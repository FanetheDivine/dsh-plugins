# Research: 右侧栏悬浮抽屉

## Repository Findings

- 目标包为 `packages/practical-tool-bundle`，前端分包在 `src/client/`，样式类能力（性能优化、经典 Markdown）通过向 `<head>` 注入带固定 id 的 `<style>` 实现，停用或卸载即移除，见 `packages/practical-tool-bundle/docs/how-it-works.md` 的「性能优化」与「经典 Markdown 样式」。
- 「体验优化」行配置页在 `src/client/experience-optimization.tsx`，当前含 7 个开关：`sidebarFileTools`、`keepTerminalMounted`、`disableTransitions`、`claudeSkills`、`reasoningReset`、`extendTurnFork`、`classicMarkdown`；开关字段同时登记在 `src/rows.ts` 与 `src/client/locales.ts`。
- 宿主 `@deepseek-ai/dsh-client-ui-layout` 的 `AppFrame` 使用三列 CSS Grid，列宽写在行内 `grid-template-columns`：`sidebar` 列、`center` 列（`minmax(400px, 1fr)`，`CENTER_MIN = 400`）、`rightbar` 列（`minmax(0px, rightbarMax)`）。右侧栏变宽会挤压中间对话列。
- 右侧栏列容器为 `.rightbarCol`，带 `data-rightbar-col` 属性，设为 `overflow: visible` 且不做裁剪；右侧栏面板 `.panel`（`[data-sidebar-right-panel]`）绝对定位于该列右缘，宽度取 `--dsh-sidebar-right-panel-width`，由框架传入的 `width` 决定。
- 宿主注释已说明面板锚定框架右缘、列宽只决定中间列是否让位，因此 0 宽轨道时面板可直接悬在中间列之上。
- 拖拽手柄 `.handle` 是 frame 的直接子元素，右侧手柄 `left = viewport - normal.rightbar`；拖动调用布局 store 的 `setRightbar`，宽度被夹在 `[RIGHTBAR_MIN = 300, viewport * RIGHTBAR_MAX_RATIO = 0.7]`，并持久化到 `localStorage` 键 `dsh.layout.widths`。
- `computeColumns` 仅在 `viewport - sidebar - CENTER_MIN >= RIGHTBAR_MIN` 时给右侧栏保留轨道；否则右侧栏直接不占轨道。
- 窄屏（框架宽度 < 768px）时右侧栏自动进入宿主全屏表现：面板宽 `calc(100vw + 1px)`、层级 40，覆盖包括左侧栏在内的整个视口；宿主全屏按钮切换的 `fullscreen` 表现同样覆盖整个视口并隐藏外侧拖拽手柄。
- 宿主公开的 `ctx.layout` 只暴露 `selectPanel`、`toggleSidebar`、`openRightbar`、`closeRightbar` 与 `panelInfo`，不暴露 `setRightbar` 或列宽状态。
- `packages/practical-tool-bundle/docs/known-risks.md` 已登记依赖宿主 `[data-rightbar-col]`、`[data-animating]` 等属性与结构的前端增强规则；本需求同属该漂移面。
- 约束：本包不能修改宿主代码，只能用前端客户端分包注入样式、脚本并读写宿主 DOM 与公开服务。
- 已确认范围：无遮罩覆盖层；在「体验优化」新增第 8 个开关，默认开启；宿主全屏表现与窄屏自动全屏保持现状。
