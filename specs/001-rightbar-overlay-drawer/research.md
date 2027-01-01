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
- 已确认范围：无遮罩覆盖层；在「体验优化」新增第 8 个开关，默认开启；宿主全屏表现与窄屏自动全屏保持现状；新开关名称「更宽的右栏」、提示文案「让右栏变得更宽，且不再挤占会话视图。」、位于配置面板第 2 行；「侧栏能力增强」更名为「右栏能力增强」。
- 两个列容器都是 frame 直接子元素，中间列紧邻 `[data-rightbar-col]` 之前；手柄带 `data-side="sidebar"` 或 `data-side="rightbar"`。
- 右侧栏座位在宿主可用空间不足时自动收起：当 `normal.rightbar = 0`（框架宽度减左侧栏与 400px 对话区下限后不足 300px）时，面板以 `canShow: false` 在宿主内部收起，插件无法从外部阻止。
- 宿主的 dockkit 宿主元素显式声明 `pointer-events: auto`，把右侧栏列设为 `pointer-events: none` 不会阻断右侧栏内部交互。
- `client.perf-optimization.js` 已验证一个分包含多个独立挂载器的模式；前端分包清单在 `tsdown.config.ts` 的 `CLIENT_CHUNKS` 登记，状态路由键在 `src/rows.ts`、`src/row-status.ts` 与 `src/client/status.ts` 三处对齐。

## Technical Decisions

### Decision 1: 对话区不被挤压的呈现方式

- **Decision**: 开启功能时给 frame 加 `data-ptb-rightbar-overlay="on"`，CSS 让紧邻 `[data-rightbar-col]` 的中间列 `grid-column: 2 / -1`，占用第二、三轨道，对话区宽度恢复为框架宽度减左侧栏占用宽度；不改写宿主行内 `grid-template-columns`。
- **Rationale**: 宿主在行内样式里写三列轨道，CSS 无法只覆盖第三列；让中间列跨两列同样得到不压缩的对话区宽度，且窗口缩放时由浏览器网格求解，无 JS 测量滞后与抖动。
- **Alternatives considered**: 用 JS 测量左侧栏宽度后以 `!important` 重建三列模板，窗口缩放与侧栏拖拽时存在一帧滞后；调用宿主公开的 `ctx.layout.openRightbar(false, …)` 会影响右侧栏自身状态上报，与其他会话面板竞争。

### Decision 2: 侧栏宽度上限与拖拽接管

- **Decision**: 在文档捕获阶段接管 `[data-side="rightbar"]` 手柄的 `pointerdown`，阻止宿主拖拽并把宽度写入 frame 上的自定义属性 `--ptb-rightbar-width`；面板宽度用 `!important` 覆盖 `--dsh-sidebar-right-panel-width`，手柄位置用 `left: calc(100% - var(--ptb-rightbar-width)) !important` 贴合。宽度在 `[300, 框架宽度 - 左侧栏渲染宽度]` 内夹取，左侧栏宽度取左侧栏元素实际渲染宽度。
- **Rationale**: 宿主 store 把宽度夹在 70% 框架宽度，无法达到「撑满对话区」；接管手柄可突破该上限，同时保留宿主手柄的命中条、光标与层级，不新增 DOM。
- **Alternatives considered**: 只做 CSS 覆盖会让宿主拖拽在 70% 处停住；自建手柄需要额外 DOM 与定位同步，且在面板未渲染时的显隐管理复杂。

### Decision 3: 宽度偏好持久化

- **Decision**: 插件以独立 `localStorage` 键保存覆盖模式下的宽度偏好；首次启用且无偏好时读取宿主当前面板渲染宽度作为初值，读取不到时回退为框架宽度 45%。
- **Rationale**: 宿主宽度状态没有公开写入口，覆盖模式的宽度与宿主 70% 上限的宽度语义不同，分开存储互不污染；关闭开关后宿主恢复原有宽度与保存行为。
- **Alternatives considered**: 直接写宿主 `dsh.layout.widths` 键会与宿主 store 的自动保存竞争，并在关闭开关后留下超上限宽度。

### Decision 4: 生效边界与宿主限制

- **Decision**: 仅当 frame 不存在 `data-rightbar-fullscreen` 且框架宽度不小于 768px（宿主自动全屏阈值）时启用覆盖；左侧栏抽屉模式与窄屏自动全屏保持宿主原样。宿主因 `normal.rightbar = 0` 自动收起右侧栏的判定不改变，记录为已知限制。
- **Rationale**: 与规格中「宿主全屏与窄屏自动全屏保持现状」一致；宿主收起判定位于宿主内部状态计算，插件无公开入口改写。
- **Alternatives considered**: 在宿主自动收起后反复调用右侧栏服务展开，会与宿主 `canShow` 判定形成循环，放弃。

### Decision 5: 指针事件与手柄边界

- **Decision**: 开启覆盖时把 `[data-rightbar-col]` 设为 `pointer-events: none`，避免宿主按 70% 上限形成的透明列拦截对话区点击；把手柄命中条收进各自一侧，`[data-side="rightbar"]` 只占边界右侧、`[data-side="sidebar"]` 左移 4px，二者在右侧栏撑满时不重叠。
- **Rationale**: 右侧栏列在覆盖模式下与面板宽度解耦，透明区域必须先让出点击；两个手柄在边界重合时需有确定分工，否则侧栏无法拖拽。
- **Alternatives considered**: 保留列宽与面板同宽可减少透明区，但面板宽度可被拖到超过宿主 70% 列宽，无法两全。

### Decision 6: 开关接入路径

- **Decision**: 新增配置字段 `rightbarOverlay`，默认 `true`，走既有「体验优化」行链路：`src/experience-optimization/index.ts` schema 与解析、`src/rows.ts` 与 `src/row-status.ts` 状态键、`src/client/status.ts` 分包键 `rightbarOverlay`、新分包 `client.rightbar-overlay.js`（`tsdown.config.ts` 登记）、`src/client/experience-optimization.tsx` 第 8 个开关与 `src/client/locales.ts` 中英文文案。
- **Rationale**: 与「禁止过渡动画」「经典 Markdown 样式」同一挂载模式，配置保存、状态轮询与热切换复用现有机制。
- **Alternatives considered**: 并入现有 `client.perf-optimization.js` 分包可少一个产物，但布局行为与性能优化语义不同，独立分包便于停用与测试。
