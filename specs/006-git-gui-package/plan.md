# Implementation Plan: Add `dsh-plugin-git-gui` Placeholder Package

**Branch**: `feat/006-git-gui-package` | **Date**: 2027-01-02 | **Spec**: [spec.md](./spec.md)

**Note**: Filled in by `/speckit-plan`.

## Summary

在 monorepo 中新增公开插件包 `packages/git-gui`（`dsh-plugin-git-gui@0.1.0`），提供最小可装载的宿主入口、浏览器中英双语字典入口、完整文档/测试/隔离真机骨架并同步根级包清单与守卫测试；通过全仓 `pnpm full-check` 与隔离真机测试后，经 `pnpm pack` 解析依赖并发布 `0.1.0` 到 npm 占坑，同时绑定 `FanetheDivine/dsh-plugins` 的 `publish.yml` GitHub Actions Trusted Publisher。

## Technical Context

**Language/Version**: TypeScript (Node.js >= 24.9.0, pnpm 11 workspace)
**Affected Packages**: `packages/git-gui`, `root`
**Primary Dependencies**: `@deepseek-ai/cordis`, `@deepseek-ai/dsh-client-locale`, `@deepseek-ai/dsh-client-ui-slots`, `@deepseek-ai/schemastery` (all via `catalog:` in `devDependencies`, zero runtime `dependencies`)
**Build & Quality**: tsdown (`--minify`, no `.d.ts`), Biome, TypeScript (`pnpm full-check`)
**Testing**: Vitest (`test:code`, `test:dist`, `test:root`) + isolated DSH `real-device-test` (`--pkg git-gui`)
**Target Platform**: DSH Host (Node.js ESM `dist/index.mjs`) and Web GUI Client (`dist/client.js`)
**Constraints**: 全仓 `@deepseek-ai/*` 经 `catalog:` 统一锁定；单向静态文档层级 DAG；中英文 `locale/*.json` 与前端字典键集一致；`pnpm pack` 产物无协议残留与内部目录泄漏；发布到 npm 后绑定 OIDC Trusted Publisher 且不新增 `.changeset/*.md`。

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Gate | Status | Notes |
| --- | --- | --- |
| Principle I (宿主依赖版本) | PASS | `packages/git-gui` 全部 `@deepseek-ai/*` 与共享开发依赖均声明在 `devDependencies` 并使用 `catalog:`；运行 `pnpm install` 后通过 `tests/dependency-versions.test.ts` |
| Principle II (测试原则) | PASS | 配备纯函数/宿主入口单测、产物新鲜度测试、`package-pack` 打包边界测试，并执行四重隔离真机测试（`--pkg git-gui`） |
| Principle III (文档结构与规范) | PASS | 同步更新根 `AGENTS.md`、`README.md`、`docs/development.md` 与 `tests/package-agents-docs.test.ts`；包内 `AGENTS.md` 100% 索引 `docs/` 与 `rdt/`；公开 `README.md` 含 shields.io npm 徽标；不添加 `.changeset/*.md` |
| Principle IV (质量门禁) | PASS | `build` 启用 `tsdown --minify` 且不输出 `.d.ts`；交付前运行全仓 `pnpm full-check` |
| Principle V (公开引用与敏感信息) | PASS | 仅使用公网 URL（npmjs.com、GitHub 仓库）与仓库相对路径，不含凭据或本机绝对路径 |
| Principle VI (前端 UI 与国际化) | PASS | `locale/zh.json`、`locale/en.json` 与 `src/client/locales.ts` 同步提供 `zh`/`en`，英文使用 sentence case，无破折号/括号补充与 U+200B/BOM |
| Principle VII (脚本规范与输出克制) | PASS | `packages/git-gui/rdt/*.ts` 采用可擦除语法 `.ts`、含 `#!/usr/bin/env node`、LF 行尾、`100755` 可执行位及 `-h`/`--help` |
| Principle VIII (工具变更性能与引用稳定) | N/A | 占位骨架不注册会话级工具影子或包装宿主工具 |
| Package `AGENTS.md` Constraints | PASS | 新建 `packages/git-gui/AGENTS.md` 严格遵循单向索引规则 |

## Project Structure

### Documentation (this feature)

```text
specs/006-git-gui-package/
├── spec.md              # Feature specification (/speckit-specify)
├── research.md          # Exploration & technical decisions (/speckit-specify, /speckit-plan)
├── plan.md              # This file (/speckit-plan)
├── quickstart.md        # Runnable verification & npm publish steps
└── tasks.md             # Phase-ordered executable tasks (/speckit-tasks)
```

### Source Code (monorepo paths)

```text
packages/git-gui/
├── package.json         # dsh-plugin-git-gui@0.1.0, catalog: deps, exports/files/dsh manifest
├── cordis.patch.yml     # Bundle preset patch inserting dsh-plugin-git-gui
├── tsconfig.json
├── tsconfig.host.json
├── tsconfig.client.json
├── tsconfig.test.json
├── tsdown.config.ts     # Host ESM + Browser __ModuleLoader__ bundle
├── vitest.config.ts     # code + dist projects
├── AGENTS.md            # Package L1b index (docs/ and rdt/ only)
├── README.md            # Public user-facing readme with npm badge
├── locale/
│   ├── en.json          # English plugin title & description
│   └── zh.json          # Chinese plugin title & description
├── docs/
│   ├── how-it-works.md  # Entry contract & frontend locale architecture
│   └── known-risks.md   # Shared host instance & placeholder scope notes
├── rdt/
│   ├── cases.md         # RDT cases (A1, C1, C2)
│   ├── env-config.ts    # RDT env customization
│   ├── run-test.ts      # Backend RDT runner (A1)
│   └── browser-test.ts  # Browser RDT runner (C1, C2)
├── src/
│   ├── index.ts         # Host entry: name, inject, Config, apply
│   ├── constants.ts     # Shared plugin id constant
│   └── client/
│       ├── index.ts     # Browser entry: register locale dictionaries
│       └── locales.ts   # zh & en dictionaries + LocaleNamespaceMap augmentation
└── tests/
    ├── plugin.test.ts           # Host & client apply / locale parity unit tests
    ├── dist-freshness.test.ts   # Dist freshness unit tests
    ├── pack-report.test.ts      # Pack report parser unit tests
    ├── package-pack.test.ts     # npm pack --dry-run tarball boundary test (test:dist)
    └── support/
        ├── dist-freshness.ts
        └── pack-report.ts

# Root files updated:
AGENTS.md                        # Register packages/git-gui
README.md                        # Register packages/git-gui + npm link
docs/development.md              # Add packages/git-gui to file map
tests/package-agents-docs.test.ts # Update expected package directory list (7 packages)
pnpm-lock.yaml                   # Updated by pnpm install
```

## Function Boundaries & Testability

- **Pure / deterministic (`[Unit: Function I/O]`)**:
  - `src/index.ts`: `name`, `inject`, `Config`, `apply(ctx)` 行为（不抛错、记录激活日志）。
  - `src/client/locales.ts` & `locale/*.json`: `zh`/`en` 键集一致、无空串、无非法不可见字符（U+200B / U+FEFF）。
  - `src/client/index.ts`: `apply(ctx)` 仅在 `locale` 服务就绪时注册命名空间与双语字典，且随 `ctx.effect` 释放。
  - `tests/support/dist-freshness.ts` & `tests/support/pack-report.ts`: 产物清单派生、新鲜度校验与 `npm pack --json` 输出归一化。
  - `tests/package-pack.test.ts`: `npm pack --dry-run --json` 校验 tarball 进出包边界与无 `.d.ts` 输出。
- **Thin host / browser adapters (`[Real-Device: DSH]`)**:
  - `rdt/run-test.ts`: 在隔离 DSH 宿主中验证插件激活且 `dist/index.mjs` 哈希与工作区一致（A1）。
  - `rdt/browser-test.ts`: 在隔离 DSH Web GUI 中验证「插件」页列出并启用 `dsh-plugin-git-gui`（C1）及控制台零报错（C2）。
- **Dependency ownership**:
  - 无运行时 `dependencies`。
  - 宿主与浏览器平台种子依赖均放 `devDependencies`（全部 `catalog:`），宿主构建 `neverBundle: true`，浏览器构建通过 `PLATFORM_MODULES` 保持平台模块 external 并内联其余代码。

## Real-Device Verification Plan

- 必须执行四重隔离真机测试（新插件包涉及宿主装载、浏览器前端入口与包元数据）：
  1. `node .agents/skills/real-device-test/scripts/setup-env.ts --pkg git-gui --json`
  2. 运行后端用例 `packages/git-gui/rdt/run-test.ts`（A1：隔离环境与版本对齐、插件已激活、`dist/index.mjs` 哈希一致）
  3. 运行浏览器用例 `packages/git-gui/rdt/browser-test.ts`（C1：插件页已安装且启用；C2：控制台与页面零报错）
  4. 测试结束后按 `real-device-test` 清理隔离临时目录。

## Complexity Tracking

*无宪章违例。*
