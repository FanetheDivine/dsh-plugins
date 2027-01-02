# Implementation Plan: 侧栏图标统一提示行为

**Branch**: `fix/010-sidebar-icon-tooltip` | **Date**: 2027-01-02 | **Spec**: [spec.md](./spec.md)

**Note**: Filled in by `/speckit-plan`.

## Summary

将 3 个插件包向左侧栏底部 `sidebar.footer.action` 注册的 4 个图标入口统一为宿主 `Tooltip` 立即提示：移除原生 `title` 属性与图标内 SVG `<title>`，悬停与键盘聚焦均以 0ms 延迟显示与 `aria-label` 一致的提示，展开侧栏时位于图标上方、窄栏时位于图标右侧，并通过宿主门户渲染。补齐清理会话按钮的 `wide` 参数、入口包裹标记与窄栏纵向排列样式，使 4 个入口共享一致的窄栏布局。同步更新机制文档、README、隔离真机用例与 changeset。

## Technical Context

**Language/Version**: TypeScript（Node.js >= 24.9.0, pnpm 11 workspace）
**Affected Packages**: `packages/better-mcp`、`packages/skill-folder`、`packages/practical-tool-bundle`
**Primary Dependencies**: 现有 `@deepseek-ai/dsh-client-ui-primitives` 的 `Tooltip`；无新增依赖
**Build & Quality**: tsdown、Biome、TypeScript（`pnpm --filter <pkg> full-check`）
**Testing**: Vitest 现有单元与打包测试，加上三包隔离 DSH `real-device-test` 浏览器用例
**Target Platform**: DSH Web GUI Client（`dist/client.js` 及按需分包）
**Constraints**: 复用宿主 `Tooltip` 与主题令牌；宿主 `Tooltip` 在 `better-mcp` 与 `practical-tool-bundle` 通过根入口导入，`skill-folder` 保持 `/client` 入口；不新增跨包共享包；不改变既有槽位 id、排序、点击行为与 i18n 键集

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Gate | Status | Notes |
| --- | --- | --- |
| Principle I (宿主依赖版本) | PASS | 不新增或调整依赖，沿用 `catalog:` 版本；无锁文件变更 |
| Principle II (测试原则) | PASS | 前端交互通过三包隔离真机浏览器用例验证，不编写假 DOM 或静态源码断言单测；现有单元测试保持通过 |
| Principle III (文档结构与规范) | PASS | 按单一归属更新三包 `docs/how-it-works.md`、用户可见说明与 `rdt/cases.md`；交付前添加三包 changeset |
| Principle IV (质量门禁) | PASS | 三个受影响包执行 `full-check`，构建保持 `tsdown --minify` 且无新增 `.d.ts` 产物 |
| Principle V (公开引用与敏感信息) | PASS | 规格与代码只引用仓库相对路径与公开 URL，不含本机路径或敏感信息 |
| Principle VI (前端 UI 与国际化) | PASS | 复用宿主 `Tooltip` 与主题令牌；提示文案沿用现有 `zh` / `en` 字典键，不新增硬编码界面文本 |
| Principle VII (脚本规范与输出克制) | N/A | 不修改或新增 `.ts` 脚本 |
| Principle VIII (工具变更性能与引用稳定) | N/A | 不涉及工具注册、影子或会话工具变更 |
| Package `AGENTS.md` Constraints | PASS | 遵循三包文档索引与真机用例约定；不修改 `widgets` 行配置结构与宿主行元数据 |

## Project Structure

### Documentation (this feature)

```text
specs/010-sidebar-icon-tooltip/
├── spec.md              # Feature specification (/speckit-specify)
├── research.md          # Exploration & technical decisions (/speckit-specify, /speckit-plan)
├── plan.md              # This file (/speckit-plan)
├── quickstart.md        # Runnable verification steps
└── tasks.md             # Phase-ordered executable tasks (/speckit-tasks)
```

本次不涉及业务数据实体或新增外部接口，不生成 `data-model.md` 与 `contracts/`。

### Source Code (monorepo paths)

```text
packages/better-mcp/
├── src/client/index.tsx          # 侧栏按钮接入宿主 Tooltip，移除原生 title
├── docs/how-it-works.md          # 记录统一提示与入口行为
├── README.md                     # 同步用户可见的侧栏入口说明
└── rdt/browser-test.ts, rdt/cases.md  # C1 覆盖无 title、立即提示与方向

packages/skill-folder/
├── src/client/sidebar-action.tsx # Tooltip 延迟改为 0ms，保持方向与入口标记
├── docs/how-it-works.md          # 记录立即提示与方向
├── README.md                     # 同步用户可见的侧栏入口说明
└── rdt/browser-test.ts, rdt/cases.md  # C0 覆盖立即提示与窄栏方向

packages/practical-tool-bundle/
├── src/client/restart.tsx        # Tooltip 方向按 wide 切换并显式 0ms，移除图标 SVG title
├── src/client/sweeper.tsx        # 接收 wide、统一入口包裹与窄栏样式，Tooltip 立即提示并按 wide 定方向
├── docs/how-it-works.md          # 记录重启与清理按钮的统一提示与窄栏排列
├── README.md                     # 同步用户可见的侧栏按钮说明
└── rdt/browser-test.ts, rdt/cases.md  # C1/C2/C3 覆盖无 title、立即提示、方向与窄栏纵向排列

.changeset/<slug>.md              # 三包 patch changeset（由 scripts/add-changeset.ts 生成）
```

## Function Boundaries & Testability

- 本次不新增纯业务逻辑函数，也不改变导出纯函数的输入输出；侧栏组件是宿主槽位与 `Tooltip` 的薄适配层。
- 统一配置为显式 `delayMs={0}`、`focusDelayMs={0}`、`portal`、`side={wide ? 'top' : 'right'}`；提示抑制沿用重启弹窗/遮罩与清理面板打开状态。
- 入口包裹统一为 `data-dsh-part="entry"` 与 `data-rail={wide ? undefined : 'rail'}`，窄栏纵向排列样式使用通用选择器匹配 `[data-dsh-part="entry"][data-rail="rail"]`，任一插件单独启用时都生效。
- 验证边界为隔离真机 DOM 断言：按钮无 `title` 属性、图标无 `<title>` 元素、悬停/聚焦 100ms 内出现唯一 `role="tooltip"`、`data-side` 与状态匹配、窄栏 `footerActions` 纵向排列。
- 依赖归属：不新增依赖；`@deepseek-ai/dsh-client-ui-primitives` 保持各包 `devDependencies` 与 tsdown 平台种子 external，运行时不内联。

## Real-Device Verification Plan

- 前端 UI 变更，三个受影响包均必须执行隔离 DSH 真机测试：
  - `node .agents/skills/real-device-test/scripts/setup-env.ts --pkg better-mcp --json` 后运行浏览器用例，C1 增加无 `title`、悬停立即出现 Tooltip、展开 `top` 与窄栏 `right` 方向断言。
  - `node .agents/skills/real-device-test/scripts/setup-env.ts --pkg skill-folder --json` 后运行浏览器用例，C0 缩短悬停等待为立即检查，并增加窄栏 `right` 方向断言。
  - `node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json` 后运行浏览器用例，C1/C2 覆盖两个按钮无 `title`、图标无 SVG `<title>`、悬停立即提示与 `top` 方向，C3 覆盖窄栏 `right` 方向与纵向排列，E6 关闭重启按钮后核对清理按钮独立维持窄栏排列。
- 同步更新三包 `rdt/cases.md` 的用例断言说明。

## Complexity Tracking

无宪章偏离项。
