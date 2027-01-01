# Implementation Plan: 加深 skill-folder 侧边栏快捷按钮图标颜色

**Branch**: `fix/007-skill-folder-icon-color` | **Date**: 2027-01-01 | **Spec**: [spec.md](./spec.md)

## Summary

将 `packages/skill-folder` 侧边栏底部快捷按钮 `.sf-sidebar-action` 的前景色由 `var(--dsw-alias-label-secondary)` 调整为宿主官方图标色令牌 `var(--dsw-alias-menu-icon)`，在不改变图标字重、尺寸与交互的前提下提升浅色与深色主题下的图标视觉清晰度，并扩展隔离真机浏览器用例 `C0` 校验主题计算色。

## Technical Context

**Language/Version**: TypeScript (Node.js >= 24, ES2024, React TSX)

**Primary Dependencies**: `@deepseek-ai/dsh-client-ui-primitives/client`, `@deepseek-ai/dsh-client-ui-sidebar/client`, `react`, `tsdown`, `vitest`, `playwright`

**Storage**: N/A

**Testing**: Vitest (`pnpm --filter dsh-plugin-skill-folder test:code` / `test:dist`)、隔离真机端到端测试（`packages/skill-folder/rdt/run-test.ts` 与 `packages/skill-folder/rdt/browser-test.ts`）

**Target Platform**: DSH 浏览器客户端（浅色与深色主题、展开态与 56px 窄栏态）

**Project Type**: DSH 插件 Monorepo 子包（`packages/skill-folder`）

**Performance Goals**: 零额外运行时开销（纯 CSS 变量替换）

**Constraints**: 遵循宿主 `--dsw-*` 主题令牌体系；不硬编码颜色；不编写 CSS 源码字面值单测；保持构建产物 `dist/client.js` 新鲜度

**Scale/Scope**: 单包 `packages/skill-folder`，改动 1 个前端样式组件与 1 个真机浏览器测试文件

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原则 / 规范 | 核对结果 | 说明 |
| --- | --- | --- |
| I. 宿主依赖版本 | PASS | 不修改任何依赖或 `pnpm-workspace.yaml` |
| II. 测试原则（`docs/testing.md`） | PASS | 无纯逻辑变更，不写 CSS 源码字面值单测；保留现有全部单测与打包测试，并在隔离真机 `C0` 校验深浅主题计算前景色与截图 |
| III. 文档结构（`docs/documentation.md`） | PASS | `packages/skill-folder/docs/how-it-works.md` 未硬编码具体颜色令牌，无需额外修改 |
| IV. 质量门禁 | PASS | 构建刷新 `dist/client.js` 并运行 `pnpm --filter dsh-plugin-skill-folder full-check` 退出码为 0 |
| V. 公开引用 | PASS | 全部提交文件只包含仓库内相对路径 |
| VI. 前端 UI 风格 | PASS | 复用宿主 `IconSkillOutlineRegular` 与官方 `--dsw-alias-menu-icon` 主题令牌，无偏离 |
| VII. 脚本规范与输出克制（`docs/scripts.md`） | PASS | 仅在既有 `rdt/browser-test.ts` 断言中补充主题色返回值与比较，无冗余日志 |
| VIII. 工具变更性能与引用稳定 | N/A | 不涉及工具影子、限制或包装定义 |
| 包专属 `packages/skill-folder/AGENTS.md` | PASS | 变更与真机验证均在 `packages/skill-folder` 内收口 |

**函数边界清单（Unit: Function I/O）**：本次变更无新增或改动的纯逻辑函数；现有 `packages/skill-folder/tests/` 全套纯函数单测继续回归运行。

**隔离真机场景清单（Real-Device: DSH）**：
- `packages/skill-folder/rdt/run-test.ts`：完整后端回归。
- `packages/skill-folder/rdt/browser-test.ts` 用例 `C0`：
  1. 浅色主题展开态：`[data-skill-folder-sidebar-action]` 计算 `color` 等于宿主当前 `--dsw-alias-menu-icon` 解析色，且相对 `--dsw-alias-label-secondary` 解析色亮度更低；尺寸 36×36、Tooltip、点击与键盘触发保持正常；留存 `c0-sidebar-expanded.png`。
  2. 窄栏态（56px rail）：纵向堆叠不溢出、可点击直达；留存 `c0-sidebar-rail.png`。
  3. 深色主题：`[data-skill-folder-sidebar-action]` 计算 `color` 随主题变化且等于深色 `--dsw-alias-menu-icon` 解析色；中英文切换正常；留存 `c0-sidebar-dark-switched.png`。

## Project Structure

### Documentation (this feature)

```text
specs/007-skill-folder-icon-color/
├── spec.md                     # Feature specification (/speckit-specify)
├── research.md                 # Exploration & technical decisions
├── references/
│   └── sidebar-icons.png       # 用户提供的侧边栏图标对比截图
├── plan.md                     # This file (/speckit-plan)
├── quickstart.md               # End-to-end validation steps
└── tasks.md                    # Task breakdown (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/skill-folder/
├── src/
│   └── client/
│       └── sidebar-action.tsx  # 修改 .sf-sidebar-action 前景色为 var(--dsw-alias-menu-icon)
├── rdt/
│   └── browser-test.ts         # 扩展 C0 用例校验浅/深色主题计算色等于 --dsw-alias-menu-icon 且浅色更深于 --dsw-alias-label-secondary
└── dist/
    └── client.js               # pnpm build 重新生成的浏览器端产物
```

**Structure Decision**: 变更完全收口在既有 `packages/skill-folder` 目录结构内，不新增模块、数据模型或外部契约（故不生成 `data-model.md` 与 `contracts/`）。

## Complexity Tracking

无宪章偏离。
