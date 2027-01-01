# Data Model: 右侧栏悬浮抽屉

## Geometry Snapshot

| 字段 | 来源 | 约束 |
| --- | --- | --- |
| `frameWidth` | 宿主 frame 元素渲染宽度 | 正数，窗口缩放与列变化时更新 |
| `sidebarWidth` | 左侧栏列元素渲染宽度 | 展开时为其宽度，收起为窄轨时取窄轨宽度，宿主隐藏左侧栏时为 0 |
| `rightbarFullscreen` | frame 的 `data-rightbar-fullscreen` 是否存在 | 为真时暂停覆盖 |
| `narrow` | `frameWidth < 768` | 为真时暂停覆盖，保持宿主自动全屏 |
| `storedWidth` | 本地宽度偏好 | 可为空，非法值忽略 |
| `hostWidth` | 宿主当前右侧栏面板渲染宽度 | 可为 0，仅用于首次初始化 |

## Derived Values

| 名称 | 规则 |
| --- | --- |
| `minWidth` | 300px |
| `maxWidth` | `max(0, frameWidth - sidebarWidth)` |
| `lowerBound` | `min(minWidth, maxWidth)`，可用宽度不足 300px 时取可用宽度，避免覆盖左侧栏 |
| `preferredWidth` | 依次取有效 `storedWidth`、大于 0 的 `hostWidth`、`floor(frameWidth * 0.45)` |
| `width` | `min(maxWidth, max(lowerBound, round(preferredWidth)))` |
| `overlayActive` | 未全屏、非窄屏且 frame 存在时为真 |

## Drag Transition

- 拖拽开始时记录起始指针横坐标与当前宽度。
- 每次指针移动按 `startWidth - (clientX - startX)` 计算目标宽度，经 `lowerBound` 与 `maxWidth` 夹取后立即写入 frame 自定义属性。
- 指针释放或取消时把最终宽度写入本地宽度偏好；左侧栏或框架尺寸变化引起的收缩不写偏好。

## Persistence

| 键 | 位置 | 内容 |
| --- | --- | --- |
| `dsh-practical-tools.rightbar-overlay.width` | `localStorage` | 覆盖模式宽度，单位 px，解析失败时视为无偏好 |

宿主自身键 `dsh.layout.widths` 在本功能开启期间保持原值，不被写入。

## Validation Rules

- 非有限数值与负数一律忽略并回落到上一有效值或默认值。
- `maxWidth` 随左侧栏或框架尺寸变化即时重算，最终宽度始终不超过 `maxWidth`。
- 功能停用或卸载后清除 frame 上的覆盖标记、自定义属性与全部观察器，不再读取本地宽度偏好。
