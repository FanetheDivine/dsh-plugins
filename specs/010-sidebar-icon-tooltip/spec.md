# Feature Specification: 侧栏图标统一提示行为

**Feature Branch**: `fix/010-sidebar-icon-tooltip`

**Created**: 2027-01-02

**Status**: Draft

**Affected Packages**: `[packages/better-mcp, packages/skill-folder, packages/practical-tool-bundle]`

**Input**: User description: "这几个插件会往左侧栏添加icon。这几个需要统一一下 去除title加上立刻相应的tooltip"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 悬停或聚焦左侧栏图标立即显示统一提示 (Priority: P1)

用户在左侧栏底部悬停或用键盘聚焦任一插件图标时，宿主样式的提示气泡立即出现，文案与按钮无障碍名称一致；展开侧栏时提示出现在图标上方，收起为窄栏时提示出现在图标右侧。

**Why this priority**: 当前各插件提示方式不一致：有的只有浏览器原生 `title`，有的延迟 500ms，有的位置固定；统一后所有入口的手感与定位一致。

**Independent Test**: 在隔离真机环境依次启用 4 个侧栏图标入口，对每个入口执行悬停与键盘聚焦，核对提示出现时机、文案与放置方向，并切换展开与窄栏状态复测。

**Acceptance Scenarios**:

1. **Given** 左侧栏展开且任一插件图标可见，**When** 用户将指针移入图标，**Then** 宿主 Tooltip 立即显示，文案与按钮 `aria-label` 一致，位于图标上方。
2. **Given** 左侧栏收起为窄栏且图标可见，**When** 用户将指针移入图标，**Then** 宿主 Tooltip 立即显示，文案与按钮 `aria-label` 一致，位于图标右侧。
3. **Given** 任一插件图标获得键盘焦点，**When** 焦点到达图标，**Then** 宿主 Tooltip 立即显示，不等待悬停延迟。
4. **Given** 当前语言切换为中文或英文，**When** 用户查看图标提示，**Then** 提示文案使用当前语言字典。

---

### User Story 2 - 侧栏图标不再出现浏览器原生 title 提示 (Priority: P1)

用户悬停左侧栏图标时只看到宿主 Tooltip，不出现延迟弹出的浏览器原生 `title` 提示，也不出现图标内 SVG `<title>` 触发的第二层提示。

**Why this priority**: 原生提示弹出慢、样式不受主题控制，并与宿主 Tooltip 重叠。

**Independent Test**: 在隔离真机环境逐个检查侧栏按钮与内部图标，确认按钮无 `title` 属性、图标无 `<title>` 元素，悬停时页面只出现一个 `role="tooltip"` 气泡。

**Acceptance Scenarios**:

1. **Given** `better-mcp` 侧栏图标，**When** 检查按钮 DOM，**Then** 按钮带 `aria-label` 且不带 `title` 属性，悬停只显示宿主 Tooltip。
2. **Given** 重启按钮侧栏图标，**When** 检查按钮与图标 DOM，**Then** 图标不含 `<title>Restart</title>`，悬停只显示宿主 Tooltip。
3. **Given** 任一插件图标，**When** 鼠标悬停并保持，**Then** 页面同时只存在一个可见的 `role="tooltip"` 气泡。

---

### User Story 3 - 窄栏下各插件图标纵向一致排列 (Priority: P2)

用户把左侧栏收起为窄栏时，无论启用哪些插件、只启用其中一个还是全部启用，底部图标都按统一间距纵向居中排列，不横向溢出。

**Why this priority**: 4 个入口共用底部动作区，缺少统一入口包裹与窄栏布局样式时，单独启用某个入口会破坏纵向排列。

**Independent Test**: 在隔离真机环境分别只启用每个插件与全部启用，收起侧栏后测量底部图标位置与容器方向。

**Acceptance Scenarios**:

1. **Given** 只启用 `practical-tool-bundle` 的清理会话按钮，**When** 收起左侧栏，**Then** 底部动作区纵向排列且图标在窄栏内居中。
2. **Given** 4 个侧栏图标全部启用，**When** 收起左侧栏，**Then** 4 个图标纵向排列、间距一致、无横向溢出。

---

### Edge Cases

- 触摸设备不显示悬停提示；点击图标仍执行原动作。
- `better-mcp` 从无待鉴权变为存在待鉴权 MCP 时，提示文案与 `aria-label` 同步切换。
- 重启按钮的确认对话框或重启遮罩打开时，提示被抑制；关闭后恢复。
- 清理会话面板打开时，提示被抑制；面板关闭后恢复。
- 侧栏在展开、窄栏与移动端抽屉之间切换时，提示方向与入口布局跟随状态更新。
- 任一插件停用或卸载后，其图标与样式移除，其他插件图标的提示与窄栏排列保持正常。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 左侧栏底部 4 个插件图标入口 MUST 使用宿主 `Tooltip` 组件提供提示，替代浏览器原生 `title` 提示。
- **FR-002**: 4 个入口的提示 MUST 在指针悬停与键盘聚焦时立即显示，不设置正延迟。
- **FR-003**: 提示文案 MUST 与对应按钮的 `aria-label` 使用同一文案来源，并随语言与状态变化同步更新。
- **FR-004**: 提示 MUST 以展开侧栏上方、窄栏右侧为放置方向，且通过宿主门户渲染避免被侧栏裁剪。
- **FR-005**: 侧栏图标按钮 MUST NOT 携带原生 `title` 属性，图标内部 MUST NOT 携带会产生原生提示的 `<title>` 元素。
- **FR-006**: 4 个入口 MUST 保留原有 36×36 圆形按钮、无障碍名称、点击行为、禁用或抑制状态与待鉴权高亮。
- **FR-007**: 4 个入口 MUST 使用统一的入口包裹标记 `data-dsh-part="entry"` 与窄栏标记 `data-rail`，并在窄栏时共享纵向排列样式。
- **FR-008**: 侧栏图标提示文案 MUST 复用现有中英文字典键，不新增硬编码界面文本。
- **FR-009**: 机制文档 MUST 记录统一的提示与入口行为，各包文档保持单一归属。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 在隔离真机环境悬停或聚焦 4 个侧栏图标，宿主 Tooltip 在 100ms 内出现，无需等待悬停延迟。
- **SC-002**: 展开侧栏时提示位于图标上方，窄栏时提示位于图标右侧，4 个入口表现一致。
- **SC-003**: 4 个侧栏按钮均无 `title` 属性，图标均无 `<title>` 元素，悬停时页面只渲染一个可见提示气泡。
- **SC-004**: 中英文切换与 `better-mcp` 待鉴权状态切换后，提示文案与按钮 `aria-label` 一致。
- **SC-005**: 任一插件单独启用或全部启用时，窄栏底部图标纵向排列且无横向溢出。
- **SC-006**: 3 个受影响包的 `full-check` 全部通过，相关隔离真机浏览器用例全部通过。

## Assumptions

- 「立刻」指悬停与聚焦延迟均为 0ms，沿用宿主 `Tooltip` 默认的显示与隐藏语义。
- 侧栏图标入口范围为 `sidebar.footer.action` 槽位的 4 个注册项：`better-mcp`、`skill-folder`、`restart-button`、`session-sweeper`。
- 各插件保持独立包实现，不新增跨插件共享包；统一体现为相同的宿主组件配置、入口标记与窄栏样式。
- 清理会话面板内部的关闭按钮提示与其他页面带延迟的 Tooltip 不在本次范围内。
- 公开插件包发布内容有变更，交付前添加 changeset。
