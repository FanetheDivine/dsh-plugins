# Implementation Plan: Lite Prompt Resource References Section

**Branch**: `feat/004-lite-prompt-url-ref` | **Date**: 2027-01-02 | **Spec**: [spec.md](./spec.md)

**Note**: Filled in by `/speckit-plan`.

## Summary

在 `packages/practical-tool-bundle/src/codex-behavior/prompts.ts` 中将简洁模式系统提示词末尾段落标题更新为 `## Resource references`，并通过共享常量 `RESOURCE_REFERENCE_RULE`、`URL_REFERENCE_RULE` 与分平台本地文件规则组成三段式结构（资源引用总纲 `[label](destination)`、本地文件规则、外部 URL 规则）；同步更新单元测试、工作机制文档与 changeset 说明。

## Technical Context

**Language/Version**: TypeScript (Node.js >= 24.9.0, pnpm 11 workspace)
**Affected Packages**: `packages/practical-tool-bundle`（无下游 `workspace:*` 依赖方）
**Primary Dependencies**: 无新增依赖
**Build & Quality**: tsdown, Biome, TypeScript (`pnpm --filter dsh-plugin-practical-tool-bundle full-check`, `pnpm check:root`)
**Testing**: Vitest (`test:code` / `test:dist` / `test:root`)
**Target Platform**: DSH Host (Node.js, Windows / Linux / macOS)
**Constraints**: 保持 `complete: true` 与 `interpolate: false`、跨平台本地文件路径隔离、`subagent`/`web` 开关独立性及纯输入输出测试契约

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Gate | Status | Notes |
| --- | --- | --- |
| Principle I (宿主依赖版本) | N/A | 无依赖版本变更 |
| Principle II (测试原则) | PASS | 单测在纯 Node 单进程中断言标题与三段式结构契约，不断言提示词原文；先更新失败测试再实施；不涉及 UI/DOM/宿主装载/工具注册/HTTP，无需隔离真机测试 |
| Principle III (文档结构与规范) | PASS | 同步更新归属文档 `packages/practical-tool-bundle/docs/how-it-works.md` 与 `.changeset/*.md`；新增常量带单句中文注释 |
| Principle IV (质量门禁) | PASS | 交付前执行 `pnpm --filter dsh-plugin-practical-tool-bundle full-check`、`pnpm check:root` 与 `pnpm affected -- --base origin/main` |
| Principle V (公开引用与敏感信息) | PASS | 仅使用仓库相对路径与标准示例域名 `https://example.com` |
| Principle VI (前端 UI 与国际化) | N/A | 无前端 UI 与 locale 变更；系统提示词面向模型保持英文 |
| Principle VII (脚本规范与输出克制) | N/A | 无脚本变更 |
| Principle VIII (工具变更性能与引用稳定) | N/A | 不涉及工具影子或根注册表变更 |
| Package `AGENTS.md` Constraints | PASS | 仅更新简洁模式静态提示词及对应 `docs/how-it-works.md` 描述 |

## Project Structure

### Documentation (this feature)

```text
specs/004-lite-prompt-url-ref/
├── spec.md              # Feature specification
├── research.md          # Exploration & technical decisions
├── issues.md            # Mid-flow issue intake log
├── plan.md              # This file
├── quickstart.md        # Runnable verification steps
└── tasks.md             # Phase-ordered executable tasks
```

### Source Code (monorepo paths)

```text
packages/practical-tool-bundle/
├── src/codex-behavior/prompts.ts      # ## Resource references 标题与三段式资源引用规则常量
├── tests/codex-behavior.test.ts       # 校验标题、3 条顶层结构、跨平台路径隔离与开关无关契约
└── docs/how-it-works.md               # 同步简洁模式预设节对 ## Resource references 的说明
```

## Function Boundaries & Testability

- 纯确定性函数（`[Unit: Function I/O]`）：
  - `buildFileReferencesSection(platform)`：按显式 `platform` 参数输出对应平台的 `## Resource references` 三段式段落，无宿主机环境耦合。
  - `buildLiteCompletePrompt(platform, options)`：组装完整静态系统提示词，将 `buildFileReferencesSection(platform)` 置于末尾，且独立于 `options.subagent` 与 `options.web`。
- 宿主适配器：
  - `packages/practical-tool-bundle/src/codex-behavior/index.ts` 未做结构变更，继续通过 `createCompletePromptSection` 注册唯一 `complete: true`、`interpolate: false` 段。
- 依赖归属：无新增依赖。

## Real-Device Verification Plan

- 不需要隔离真机测试：本变更仅修改纯函数 `buildFileReferencesSection` 返回的静态提示词文本，不涉及前端 UI、用户交互、DOM、宿主装载、`cordis.patch.yml`、工具注册或前后端 HTTP 通信。
- 通过 `pnpm --filter dsh-plugin-practical-tool-bundle full-check` 与 `pnpm check:root` 完整覆盖源码类型检查、代码规范、单元测试、压缩构建、产物新鲜度与打包进出边界检查。

## Complexity Tracking

无宪章违规项。
