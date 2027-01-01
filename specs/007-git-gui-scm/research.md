# Research: VS Code 风格 Git GUI 插件 (`dsh-plugin-git-gui`)

## Repository Findings

- **现有骨架范围**：`packages/git-gui` 当前为 `0.1.0` 最小可装载占位包，包含宿主入口 `src/index.ts`（空 `inject`、空 `Config`、仅记录激活日志）、浏览器入口 `src/client/index.ts`（仅注册 `dsh-plugin-git-gui` 双语字典）、双语元数据 `locale/zh.json` 与 `locale/en.json`、`cordis.patch.yml`、打包边界测试 `tests/` 与 3 条隔离真机骨架 `rdt/`。
- **构建与打包约束**：`packages/git-gui/tsdown.config.ts` 产出宿主 ESM 产物 `dist/index.mjs`（依赖 external）与浏览器 CJS 闭包工厂 `dist/client.js`（仅 `PLATFORM_MODULES` external，其余内联）。`PLATFORM_MODULES` 已包含 `@tanstack/react-virtual`，可用于大列表虚拟滚动而零额外体积开销。
- **宿主锁定版本**：根 `pnpm-workspace.yaml` 将全仓 `@deepseek-ai/dsh-*` 依赖锁定为同一版本，所有 `@deepseek-ai/*` 依赖通过 `catalog:` 引用。
- **宿主同源通信与实时推送能力**：
  - `packages/skill-folder/src/routes.ts` 与 `packages/better-mcp/src/routes.ts` 通过 `connection.fetch.register(...)` 注册同源鉴权 JSON 路由。
  - `@deepseek-ai/dsh-host-webserver` 的 `WebRoute` 原生支持长连接响应（如 SSE，`auth` 默认 `'required'`），可用于基于本地文件系统/Git 元数据变更事件的实时推送，避免轮询。
- **宿主右侧栏分栏真实能力与边界**（核实自 `@deepseek-ai/dsh-client-ui-sidebar-right` 与 `@deepseek-ai/dsh-client-ui-dockkit`）：
  - 右侧栏支持注册自定义 Tab 类型（`ctx.sidebarRightTabs.register`）并通过 `ctx.sidebarRight.openTab` / `openContent` / `openResource` 打开页面型或资源型 Tab。
  - 停靠区最多允许 **2 个水平分栏**；`ctx.sidebarRight.split(paneId)` 与 `preferNewPane: true` 总是将新分栏创建在目标分栏的**右侧**，初始比例均分 50%/50%（用户手动拖动范围为 20%–80%，宿主持久化至 localStorage）。
  - 公开接口 `ISidebarRight` **不暴露**程序化设置分栏宽度比例（`resizeSplit`）、将任意第三方 Tab 跨栏移动或拦截第三方 Tab 打开前重定向的能力。
  - 对于本插件自身发起的打开动作，可通过组合 `split(paneId)`、`openTab(..., { paneId })` 与 `replaceTab` 实现「左栏放 Diff / History / 大空间视图、右栏放窄 Git 主面板」的稳定落位。
- **宿主会话输入框扩展位**（核实自 `@deepseek-ai/dsh-client-ui-conversation`）：
  - `conversation.composer.dock`：输入框卡片下方的会话级状态条，适合展示 Worktree、分支与同步状态。
  - `conversation.input.left` / `conversation.input.right`：输入框底部工具栏内的紧凑控件。
  - 所有挂在 composer 内的悬浮弹层必须通过 portal 渲染到 `document.body`，避免被 docked composer 容器裁剪。
  - 当前会话工作目录可通过 `useProjection('workingDirectory')` 与 `useSession(s => s.cwd)` 实时读取。
- **可复用宿主组件工厂**：
  - `sidebar.files.tree`（`@deepseek-ai/dsh-client-ui-sidebar-files`）与 `code.viewer`（`@deepseek-ai/dsh-client-ui-code-viewer`），也可通过 `ctx.sidebarRight.openResource` 打开 DSH 原生文件预览。
- **宪章与测试约束**：
  - 前端 UI 须匹配 DSH 主题令牌（`--dsw-alias-*`），禁止 `iframe`；全部用户可见文案经 `src/client/locales.ts` 提供完整且键集一致的 `zh` / `en` 双语字典。
  - 必须配套纯 Node 自封闭单测（禁假 DOM / `renderToStaticMarkup`）与四重隔离真机测试（`rdt/`）。
