# Feature Specification: 加深 skill-folder 侧边栏快捷按钮图标颜色

**Feature Branch**: `fix/007-skill-folder-icon-color`

**Created**: 2027-01-01

**Status**: Draft

**Affected Packages**: `packages/skill-folder`

**Input**: User description: "skillfolder的icon在最右边 icon颜色加深一点"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 侧边栏底部 skill-folder 图标颜色加深且保持主题自适应 (Priority: P1)

用户打开 DSH 客户端时，侧边栏底部快捷按钮区最右侧显示 `skill-folder` 入口图标。相比原次级文本色，用户希望该图标颜色更深一点，在浅色背景下与左侧相邻快捷图标视觉清晰度均衡，并在深色主题下保持清晰的反差。

**Why this priority**: 直接解决用户反馈的视觉辨识度偏浅问题，属于唯一核心诉求。

**Independent Test**: 在隔离真机 DSH 宿主中打开主界面，分别在浅色主题与深色主题下检查侧边栏底部 `[data-skill-folder-sidebar-action]` 按钮的计算前景色与渲染截图，并验证展开态、收起窄栏态及点击/键盘直达配置页功能正常。

**Acceptance Scenarios**:

1. **Given** DSH 宿主处于浅色主题且侧边栏处于展开态，**When** 侧边栏底部渲染 `skill-folder` 快捷按钮，**Then** 图标前景色深于原次级文本色（对比度高于 `--dsw-alias-label-secondary`），整体视觉层次与相邻快捷图标协调。`[Real-Device: DSH]`
2. **Given** DSH 宿主切换为深色主题，**When** 观察侧边栏底部 `skill-folder` 快捷按钮，**Then** 图标前景色随深色主题自动切换为更高对比度的浅色，在深色背景下清晰可见。`[Real-Device: DSH]`
3. **Given** 侧边栏在展开态与收起窄栏态之间切换，**When** 用户悬停、聚焦、点击或按键盘回车触发 `skill-folder` 快捷按钮，**Then** 按钮保持 36×36 尺寸、悬停背景、焦点环、Tooltip 提示与直达插件配置页行为不变。`[Real-Device: DSH]`

---

### Edge Cases

- 深色主题切换时，图标不得使用硬编码浅色或深色十六进制值，确保深浅主题下均有足够对比度。
- 侧边栏收起为 56px 窄栏态时，按钮前景色与居中布局不受影响。
- 本次变更仅调整侧边栏底部快捷按钮图标前景色，不影响插件商店的彩色图标（`icon.svg`）、插件配置页样式或其他插件包的侧栏图标。
- 本次变更不改动纯逻辑函数，按 `docs/testing.md` 禁止编写 CSS 源码字面值单测，既有单元测试与构建打包校验均需继续通过。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `packages/skill-folder` 的侧边栏底部快捷按钮 MUST 将默认图标前景色调整为比 `--dsw-alias-label-secondary` 更深一档的宿主原生 `--dsw-*` 主题令牌（在浅色模式下视觉更深，在深色模式下自动切换为清晰高对比度浅色）。
- **FR-002**: 侧边栏底部快捷按钮 MUST 继续使用宿主内置图标与 `currentColor` 继承机制，保持图形比例与线条均匀，不引入硬编码颜色值。
- **FR-003**: 侧边栏底部快捷按钮的尺寸、交互反馈（悬停背景、焦点环、Tooltip）、展开/收起适配、中英文无障碍名称与点击直达配置页功能 MUST 保持不变。
- **FR-004**: 隔离真机浏览器测试 MUST 验证浅色模式下图标计算色深于 `--dsw-alias-label-secondary`、深色模式下自动跟随主题变化，并留存浅色与深色截图取证。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 浅色主题下，`[data-skill-folder-sidebar-action]` 的计算前景色相对 `--dsw-alias-label-secondary` 亮度更低，且与宿主官方图标色令牌一致。
- **SC-002**: 深色主题下，`[data-skill-folder-sidebar-action]` 的计算前景色自动切换为高对比度浅色，与浅色主题计算色不同。
- **SC-003**: `pnpm --filter dsh-plugin-skill-folder full-check` 退出码为 0，且隔离真机测试（含侧边栏快捷按钮用例 `C0`）全部通过、浏览器控制台零报错。

## Assumptions

- 仅修改 `packages/skill-folder` 的侧边栏底部快捷按钮颜色，不联动修改 `better-mcp` 或 `practical-tool-bundle` 的侧栏图标。
- 图标加深幅度以宿主 `--dsw-alias-menu-icon`（浅色 `#353638`、深色 `#ebeef2`）为准，比原 `--dsw-alias-label-secondary`（浅色 `#61666b`、深色 `#cfd3d6`）加深一档，避免直接跳到纯黑 `#0f1115` 显得过于突兀。
- 保持 `IconSkillOutlineRegular` 图标组件不变，避免因 `IconSkillOutlineMedium` 仅加粗内部线条而造成外框与内线粗细失衡。
