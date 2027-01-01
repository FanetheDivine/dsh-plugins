# Implementation Plan: 右侧栏悬浮抽屉

**Branch**: `[feat/001-rightbar-overlay-drawer]` | **Date**: 2027-01-02 | **Spec**: [spec.md](./spec.md)

**Note**: Filled in by `/speckit-plan`.

## Summary

在「体验优化」行新增第 8 个开关 `rightbarOverlay`，默认开启。开启时右侧栏不再占用宿主网格的第三列来挤压对话区：中间列跨占第二、三列保持原宽度，右侧栏面板通过样式变量覆盖宽度并浮在对话区之上。插件在捕获阶段接管宿主右侧栏手柄，把宽度夹在最小 300px 与「框架宽度减左侧栏渲染宽度」之间，突破宿主 70% 上限，实现撑满对话区且不覆盖左侧栏。关闭开关或卸载插件后移除样式、属性、监听与本地宽度偏好占用，恢复宿主默认挤压行为。

## Technical Context

**Language/Version**: TypeScript (Node.js >= 24.9.0, pnpm 11 workspace)
**Affected Packages**: `packages/practical-tool-bundle`
**Primary Dependencies**: 无新增依赖；使用现有 `@deepseek-ai/cordis`、`@deepseek-ai/dsh-client-ui-primitives` 与宿主 CSS 变量
**Build & Quality**: tsdown 分包构建、Biome、TypeScript（`pnpm --filter dsh-plugin-practical-tool-bundle full-check`）
**Testing**: Vitest 代码测试 + 隔离 DSH 真机测试（`--pkg practical-tool-bundle`）
**Target Platform**: DSH Web GUI Client `dist/client.js` 与新增按需分包 `dist/client.rightbar-overlay.js`；宿主行配置与状态路由在 `dist/index.mjs` 与 `dist/experience-optimization.mjs`
**Constraints**: 不修改宿主源码，只依赖宿主 DOM 属性与公开服务；配置与状态路由需三处对齐；前端文案中英文齐全；CSS 复用 `--dsw-*` 与 `--ds-*` 令牌

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Gate | Status | Notes |
| --- | --- | --- |
| Principle I (宿主依赖版本) | N/A | 不新增或升级 `@deepseek-ai/*` 依赖 |
| Principle II (测试原则) | PASS | 宽度计算与状态判定做纯输入输出单测；DOM 接管与交互走隔离真机用例；不伪造 DOM |
| Principle III (文档结构与规范) | PASS | 更新本包 `AGENTS.md`、`docs/how-it-works.md`、`docs/known-risks.md`、`README.md` 与 `rdt/cases.md`；公开包运行时变更添加 changeset |
| Principle IV (质量门禁) | PASS | 交付前执行受影响包 `full-check`，构建保持压缩且无 `.d.ts` 输出 |
| Principle V (公开引用与敏感信息) | PASS | 规格与文档只写仓库相对路径与宿主包名 |
| Principle VI (前端 UI 与国际化) | PASS | 第 8 个开关复用原生 `Switch`，文案经 `src/client/locales.ts` 同时提供中英文，英文使用 sentence case |
| Principle VII (脚本规范与输出克制) | N/A | 不新增或修改脚本 |
| Principle VIII (工具变更性能与引用稳定) | N/A | 不涉及工具注册与影子 |
| Package `AGENTS.md` Constraints | PASS | 同步更新功能行清单、前端分包清单、已知风险与真机用例 |

## Project Structure

### Documentation (this feature)

```text
specs/001-rightbar-overlay-drawer/
├── spec.md              # Feature specification (/speckit-specify)
├── research.md          # Repository findings & technical decisions
├── plan.md              # This file (/speckit-plan)
├── data-model.md        # Geometry state, clamp rules & persistence
├── quickstart.md        # Isolated real-device validation steps
└── tasks.md             # Phase-ordered executable tasks (/speckit-tasks)
```

### Source Code (monorepo paths)

```text
packages/practical-tool-bundle/
├── src/
│   ├── rows.ts                                   # 新增状态键 rightbarOverlay
│   ├── row-status.ts                             # 读取 rightbarOverlay 开关
│   ├── experience-optimization/index.ts          # 配置 schema、解析与默认值
│   └── client/
│       ├── rightbar-overlay.ts                   # 新增分包：纯计算导出 + 挂载器
│       ├── status.ts                             # 新增分包键与加载项
│       ├── experience-optimization.tsx           # 第 8 个开关
│       └── locales.ts                            # 中英文标签与提示
├── tsdown.config.ts                              # 登记 client.rightbar-overlay.js
├── tests/
│   ├── client-rightbar-overlay.test.ts           # 新增纯计算用例
│   ├── client-experience-optimization.test.ts    # 8 开关草稿与差异
│   ├── experience-optimization.test.ts           # 配置解析
│   ├── row-status.test.ts                        # 状态读取
│   ├── status-route.test.ts                      # 状态路由回答
│   └── client-status.test.ts                     # 分包装卸
├── docs/
│   ├── how-it-works.md                           # 包结构、分包清单与机制
│   └── known-risks.md                            # 宿主属性依赖登记
├── rdt/
│   ├── cases.md                                  # 更新 E4 并新增右侧栏覆盖用例
│   └── browser-test.ts                           # 真机断言
├── AGENTS.md                                     # 功能行清单
└── README.md                                     # 用户可见功能
```

## Function Boundaries & Testability

- `[Unit: Function I/O]` `resolveRightbarOverlayState`：输入框架宽度、左侧栏渲染宽度、宿主全屏与抽屉标记、已保存宽度与宿主面板宽度，输出是否启用覆盖与最终宽度。
- `[Unit: Function I/O]` `clampRightbarOverlayWidth` 与 `dragRightbarOverlayWidth`：在最小宽度 300px 与最大宽度「框架宽度减左侧栏宽度」之间夹取，覆盖可用宽度小于最小宽度、左侧栏消失、越界拖拽与非法数值输入。
- `[Unit: Function I/O]` 配置解析、状态读取与配置草稿差异沿用现有纯函数测试，补 `rightbarOverlay` 缺省、关闭与非法值分支。
- `[Real-Device: DSH]` `installRightbarOverlay`：注入与回收样式、观察框架与左侧栏尺寸、写入与清理属性与自定义属性、捕获阶段接管手柄拖拽、读写本地宽度偏好。
- 依赖归属：不新增第三方依赖；宿主模块只使用现有 `catalog:` 注入与平台模块表。

## Real-Device Verification Plan

隔离真机测试必需，覆盖前端布局、交互与配置热更新。

- 在特性 worktree 中执行 `node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json` 搭建四重隔离环境。
- 更新 `packages/practical-tool-bundle/rdt/cases.md`：
  - A3：状态路由回答新增 `rightbarOverlay` 且为 `true`。
  - E4：体验优化配置面板开关数由 7 改为 8，关闭「禁止过渡动画」不影响其余开关。
  - 新增用例覆盖：展开右侧栏前后中间列宽度不变；把右侧栏拖到最宽后面板左边缘对齐左侧栏右边缘；展开并拖宽左侧栏后右侧栏即时收缩不越界；关闭再开启第 8 个开关分别恢复宿主挤压与覆盖表现；宿主全屏按钮与 390×844 窄屏自动全屏保持原样；全程控制台零报错。
- 在 `packages/practical-tool-bundle/rdt/browser-test.ts` 实现上述断言并保存截图，用例通过后保留隔离 GUI 供用户审查。

## Complexity Tracking

无宪章违规项。
