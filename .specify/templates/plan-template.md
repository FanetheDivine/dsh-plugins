# Implementation Plan: [FEATURE]

**Branch**: `[<type>/<NNN>-<feature-name>]` | **Date**: [DATE] | **Spec**: [spec.md](./spec.md)

**Note**: Filled in by `/speckit-plan`.

## Summary

[Primary requirement + technical approach from research]

## Technical Context

**Language/Version**: TypeScript (Node.js >= 24.9.0, pnpm 11 workspace)
**Affected Packages**: [e.g., `packages/<pkg>`, downstream dependents, `root`]
**Primary Dependencies**: [e.g., `@deepseek-ai/dsh-*` via `catalog:`, `zod`, `react`, or `none`]
**Build & Quality**: tsdown, Biome, TypeScript (`pnpm check` / `pnpm full-check`)
**Testing**: Vitest (`test:code` / `test:dist` / `test:root`) + isolated DSH `real-device-test` (`--pkg <pkg>`)
**Target Platform**: DSH Host (Node.js) and/or Web GUI Client (`dist/client.js`)
**Constraints**: [e.g., host compatibility, volatile config reload, i18n parity, zero cross-package regression]

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Check every applicable principle in `.specify/constitution.md` (I–VIII) and each affected package's `packages/<pkg>/AGENTS.md`.

| Gate | Status | Notes |
| --- | --- | --- |
| Principle I (宿主依赖版本) | PASS / N/A | |
| Principle II (测试原则) | PASS / N/A | |
| Principle III (文档结构与规范) | PASS / N/A | |
| Principle IV (质量门禁) | PASS / N/A | |
| Principle V (公开引用与敏感信息) | PASS / N/A | |
| Principle VI (前端 UI 与国际化) | PASS / N/A | |
| Principle VII (脚本规范与输出克制) | PASS / N/A | |
| Principle VIII (工具变更性能与引用稳定) | PASS / N/A | |
| Package `AGENTS.md` Constraints | PASS / N/A | |

## Project Structure

### Documentation (this feature)

```text
specs/[###-feature]/
├── spec.md              # Feature specification (/speckit-specify)
├── research.md          # Exploration & technical decisions (/speckit-specify, /speckit-plan)
├── references/          # Cached external docs & UI assets (when applicable)
├── plan.md              # This file (/speckit-plan)
├── data-model.md        # Entities & validation rules (when data is involved)
├── quickstart.md        # Runnable verification steps
├── contracts/           # External interface contracts (when applicable)
└── tasks.md             # Phase-ordered executable tasks (/speckit-tasks)
```

### Source Code (monorepo paths)

```text
packages/<pkg>/
├── src/                 # Host & optional client/ source modules
├── tests/               # Unit, contract, pack, and dist tests
├── docs/                # Package-specific static docs
└── rdt/                 # Package-specific real-device test hooks & cases

# Include root paths (`docs/`, `scripts/`, `tests/`, `.specify/`, `.agents/skills/`) when affected.
```

## Function Boundaries & Testability

- List pure / deterministic core functions (`[Unit: Function I/O]`) vs thin I/O or host adapters (`[Real-Device: DSH]`).
- State explicit dependency ownership (`devDependencies` external vs `dependencies` bundled) for any new dependency.

## Real-Device Verification Plan

- State whether isolated DSH real-device testing (`node .agents/skills/real-device-test/scripts/setup-env.ts --pkg <pkg> --json`) is required (mandatory for host/tool/client/config/dependency changes) and which cases in `packages/<pkg>/rdt/cases.md` apply or must be added.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --- | --- | --- |
