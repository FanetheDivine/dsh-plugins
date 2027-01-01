# Research: 加深 skill-folder 侧边栏快捷按钮图标颜色

## External References

| Source | Public URL | Cached Path |
| --- | --- | --- |
| 用户提供的侧边栏底部快捷按钮对比截图 | — | `specs/007-skill-folder-icon-color/references/sidebar-icons.png` |

## Repository Findings

- 目标文件位于 `packages/skill-folder/src/client/sidebar-action.tsx`。
- `.sf-sidebar-action` 当前使用 `color: var(--dsw-alias-label-secondary)`，内部渲染宿主组件 `<IconSkillOutlineRegular size={18} />`，图标图形通过 `currentColor` 继承按钮前景色。
- 在宿主 `@deepseek-ai/dsh-client-ui-primitives` 中，`IconSkillOutlineRegular` 使用 `ICON_REGULAR_STROKE = 1` 的细描边；相邻侧栏按钮（清理会话扫帚约 1.35px 描边、better-mcp 约 1.3px 实心线条）线宽更粗，因此同用 `--dsw-alias-label-secondary` 时 `skill-folder` 图标视觉偏浅。
- 宿主 `@deepseek-ai/dsh-client-ui-primitives` 另提供 `IconSkillOutlineMedium`（1.3px 描边），但 `skill-outline` 外框路径为固定 1 单位实心填充，仅内部两条横线与星标响应描边宽度，直接切换字重会导致内粗外细不均衡。
- 宿主主题 `@deepseek-ai/dsh-client-ui-theme` 提供的中性图标/文本令牌阶梯如下：
  - `--dsw-alias-label-secondary`：浅色 `#61666b`（`neutral-bluish-700`），深色 `#cfd3d6`（`neutral-bluish-300`）。
  - `--dsw-alias-menu-icon`：浅色 `#353638`（`neutral-bluish-800`），深色 `#ebeef2`（`neutral-bluish-100`，引用 `--dsw-alias-label-primary-dimmed`）。
  - `--dsw-alias-label-primary`：浅色 `#0f1115`（`neutral-bluish-1000`），深色 `#f9fafb`（`neutral-bluish-50`）。
- 宪章原则 VI 要求前端 UI 变更优先复用宿主 `--dsw-*` 主题令牌；`--dsw-alias-menu-icon` 是宿主 `Menu.module.css` 与 `SearchField.module.css` 使用的官方图标色令牌，浅色模式下比 `--dsw-alias-label-secondary` 加深一档且不至于纯黑，深色模式下自动切换为更高对比度浅色。
- 测试约束（`docs/testing.md` 与宪章原则 II）：
  - Small 层单元测试禁止断言 CSS 源码字面值。
  - 前端 UI 变更必须执行隔离真机测试（`[Real-Device: DSH]`）。`packages/skill-folder/rdt/browser-test.ts` 的 `C0` 用例已覆盖 `[data-skill-folder-sidebar-action]` 的展开态、窄栏态、深浅主题计算颜色与截图取证，可扩展校验图标计算色深于 `--dsw-alias-label-secondary` 且匹配目标主题令牌。
- 打包与门禁约束（宪章原则 IV）：修改 `src/client/sidebar-action.tsx` 后需构建更新 `dist/client.js`，并通过 `pnpm --filter dsh-plugin-skill-folder full-check`（含 `dist-freshness` 与 `package-pack` 校验）。
