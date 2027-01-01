# Implementation Plan: 实机测试 Skill 交付、复用与后台测试优化

**Branch**: `feat/005-rdt-skill-workflow` | **Date**: 2027-01-02 | **Spec**: [spec.md](./spec.md)

## Summary

本次变更从四个维度完善全仓 `real-device-test` skill 与 `packages/practical-tool-bundle` 现有真机用例：

1. 将隔离 mock 文件独立存放于 `<profileDir>/rdt-mock/` 并纳入 `cordis.patch.yml` 的 `hmr.config.root`，新增 `sync-mock.ts` 实现仅热重载 `rdt-mock` 插件而不重启 GUI。
2. 在 `SKILL.md` 置顶「复用 GUI 与热更新」硬约束与改动对照表，将阶段 3 的 `browser-test.ts` 改为后台任务运行并立即交付 `guiUrl`、验证会话或 15 秒中断命令与清理命令。
3. 规范通用内联指令构造原则与两类人工审查交付要求（静态会话留存 + 过程态 15 秒等待命令）。
4. 改造 `packages/practical-tool-bundle/rdt/browser-test.ts` 的现有用例 `C9`（Spec 2）与 `E17`（Spec 3），去除 `[RDT_DIR_LINK]` 与 `[RDT_WAIT_ABORT]` 包专属触发标记，改用纯通用 `MOCK_TEXT:` / `MOCK_TOOL:` / `MOCK_STEP` / `MOCK_ERROR:` 构造，并保留 `C9` 会话与 `E17` 15 秒中断命令到侧栏和报告。

## Technical Context

**Language/Version**: TypeScript (Node.js >= 24.9.0, pnpm 11 workspace, erasable syntax for scripts)
**Affected Packages**: `root` (`.agents/skills/real-device-test/`, `tests/`), `packages/practical-tool-bundle` (`rdt/` only)
**Primary Dependencies**: 仅使用 Node 内置模块与仓库既有依赖（`playwright`、`yaml`、`vitest`），不新增任何依赖
**Build & Quality**: tsdown, Biome, TypeScript (`pnpm full-check`, `tsconfig.scripts.json`)
**Testing**: Vitest (`pnpm test:root`) + isolated DSH `real-device-test` (`--pkg practical-tool-bundle`)
**Target Platform**: Node.js CLI 脚本与真实 DSH 隔离宿主 + Playwright Chrome
**Constraints**: 严格遵守四重隔离不变量、脚本可擦除 TS 语法、独立 CLI 含 `#!/usr/bin/env node` / LF / `100755` / `--help`、纯工程与 `rdt/` 变更不添加 changeset

## Constitution Check

| Gate | Status | Notes |
| --- | --- | --- |
| Principle I (宿主依赖版本) | PASS | 不修改任何 `@deepseek-ai/*` 依赖或 `pnpm-workspace.yaml` |
| Principle II (测试原则) | PASS | `rdt-mock` 路径、同步改写与 `cordis.patch.yml` 补丁生成在 `tests/rdt-isolation.test.ts` 补齐纯逻辑单测；并在隔离 DSH 宿主上执行真机验证 |
| Principle III (文档结构与规范) | PASS | 更新 `SKILL.md`、`references/cases.md`、`references/pitfalls.md` 与 `packages/practical-tool-bundle/rdt/cases.md`；不改动公开包发布产物，不新增 `.changeset/*.md` |
| Principle IV (质量门禁) | PASS | 根级脚本与测试变更交付前执行全仓 `pnpm full-check` |
| Principle V (公开引用与敏感信息) | PASS | 仅使用仓库相对路径与 `<PROFILE>` / `http://127.0.0.1:<port>` 占位符 |
| Principle VI (前端 UI 与国际化) | N/A | 不改动任何插件前端 UI 或字典 |
| Principle VII (脚本规范与输出克制) | PASS | 新增 `sync-mock.ts` 使用可擦除 TS 语法，具备 `#!/usr/bin/env node`、LF、`100755` 与 `--help`，单行克制输出 |
| Principle VIII (工具变更性能与引用稳定) | N/A | 不改动会话工具影子或工具注册实现 |
| Package `AGENTS.md` Constraints | PASS | `packages/practical-tool-bundle/rdt/cases.md` 与测试代码保持一致，不违反单向文档层级 |

## Project Structure

### Documentation (this feature)

```text
specs/005-rdt-skill-workflow/
├── spec.md              # Feature specification
├── research.md          # Repository findings & technical decisions
├── plan.md              # This file
├── quickstart.md        # Runnable verification steps
└── tasks.md             # Phase-ordered executable tasks
```

### Source Code (monorepo paths)

```text
.agents/skills/real-device-test/
├── SKILL.md                    # 置顶复用 GUI / 热更新约束、对照表、通用内联构造、后台 browser-test 与交付规范
├── references/
│   ├── cases.md                # 更新通用用例构造规范与人工审查报告模板（验证会话 + 15s 中断命令）
│   └── pitfalls.md             # 更新 mock 热重载条目（sync-mock.ts 替代重启 GUI）
└── scripts/
    ├── rdt-lib.ts              # RealDeviceTestState 增加可选 mockProviderSrc / mockDirectiveSrc 字段
    ├── plugin-ops.ts           # 新增 resolveMockPluginPaths / syncMockFiles，writeIsolationCordisPatch 自动纳入 rdt-mock HMR
    ├── setup-env.ts            # 使用 syncMockFiles 写入 <profileDir>/rdt-mock/ 并记录源路径
    └── sync-mock.ts            # 新增独立 CLI：同步 mock 文件触发 Cordis HMR 仅热重载 rdt-mock

packages/practical-tool-bundle/rdt/
├── browser-test.ts             # C9 改用 MOCK_TEXT 并后置保留验证会话；E17 改用 15s sleep MOCK_TOOL 与 MOCK_STEP+MOCK_ERROR；报告写入验证会话与 15s 命令
├── mock-provider.ts            # 移除 [RDT_DIR_LINK] 与 [RDT_WAIT_ABORT] 包专属触发标记
└── cases.md                    # 同步更新触发标记列表及 C9 / E17 描述

tests/
└── rdt-isolation.test.ts       # 新增 resolveMockPluginPaths、syncMockFiles 与 writeIsolationCordisPatch 的 rdt-mock HMR 单测
```

## Function Boundaries & Testability

- `[Unit: Function I/O]` 纯逻辑与隔离临时目录单测（`tests/rdt-isolation.test.ts`）：
  - `resolveMockPluginPaths(profileDir)`：返回 `mockDir`、`providerPath`、`directivePath`。
  - `syncMockFiles({ profileDir, mockProviderSrc, mockDirectiveSrc })`：将 mock 源码同步写入 `<profileDir>/rdt-mock/`，自动将 `'../../../.agents/skills/real-device-test/scripts/mock-directive.ts'` 改写为 `'./mock-directive.ts'`，缺失源文件时抛出明确错误。
  - `writeIsolationCordisPatch(...)`：验证 `rdt-mock` 指向 `<profileDir>/rdt-mock/mock-provider.ts`，且 `hmr.config.root` 自动包含并去重 `<profileDir>/rdt-mock`。
- `[Real-Device: DSH]` 真实隔离宿主验证（`--pkg practical-tool-bundle`）：
  - 验证 `setup-env.ts` -> `run-test.ts` -> `gui-up.ts` -> `sync-mock.ts` 仅热重载 `rdt-mock`（GUI PID 与 `guiUrl` 不变）。
  - 验证后台运行 `browser-test.ts`，`C9` 与 `E17` 全部通过，结束后侧栏保留 `C9` 验证会话，`report.md` 包含 `C9` 会话与 `E17` 的 15 秒中断命令。

## Real-Device Verification Plan

- 必须对 `packages/practical-tool-bundle` 执行四重隔离真机测试：
  1. `node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json`
  2. `node .agents/skills/real-device-test/scripts/run-test.ts --profile <PROFILE>`
  3. `node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE>`
  4. 执行 `node .agents/skills/real-device-test/scripts/sync-mock.ts --profile <PROFILE>` 验证 mock 热重载不改变 GUI PID 与 `guiUrl`。
  5. 以后台任务启动 `node .agents/skills/real-device-test/scripts/browser-test.ts --profile <PROFILE>`，确认 `C9`、`E17` 及全部用例通过且侧栏保留 `C9` 验证会话。
  6. 保持隔离 GUI 运行并交付给用户审查。

## Complexity Tracking

无宪章偏离。
