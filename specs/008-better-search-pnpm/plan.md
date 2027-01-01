# Implementation Plan: 更好的 grep & glob 显式路径搜索增强

**Branch**: `fix/008-better-search-pnpm` | **Date**: 2027-01-01 | **Spec**: [spec.md](./spec.md)

## Summary

修复 `packages/practical-tool-bundle` 中 `better-search`（`glob` 与 `grep`）在显式指定 `path` 时的两类通用缺陷（覆盖 pnpm `node_modules` 及所有同构目录，不硬编码目录名）：

1. **祖先忽略规则解除（`grep`）**：新增 `src/better-search/ignore.ts`，复用 `src/sidebar-file-tools/dir-search.ts` 的规则解析逻辑，沿父链检查 `.gitignore`、`.ignore`、`.rgignore` 与 `.git/info/exclude`；当显式 `path` 已被祖先忽略或跨仓库软链指向外部目录树时，向 ripgrep 注入 `--no-ignore-parent`，同时保留目标目录自身内部的忽略文件。
2. **显式 `path` 符号链接子目录发现（`glob` 与 `grep`）**：新增 `src/better-search/symlinks.ts`，当显式传入指向目录的 `path` 时执行有界两级优先 BFS，过滤悬空软链、循环软链与同可见度内部互链后，将有效软链子目录按字节预算分批作为位置参数追加到 ripgrep 命令，按逻辑路径还原结果。
3. **文案、文档与验证同步**：更新 `src/better-search/tools.ts` 的工具描述与空结果提示、`docs/how-it-works.md`、`docs/known-risks.md`，补充函数边界单测与隔离真机用例。

## Technical Context

**Language/Version**: TypeScript（Node.js >= 24.9，ES2024，strict mode）

**Primary Dependencies**: Node.js 内置模块（`node:fs/promises`、`node:path`）、宿主运行时模块 `@deepseek-ai/dsh-tool-fs-search`、包内已有纯逻辑 `src/sidebar-file-tools/dir-search.ts`（`parseGitignoreFile`、`matchGitignoreRules`、`VCS_METADATA_NAMES`）；不新增外部依赖。

**Storage**: N/A（无持久化状态，仅只读文件系统探测）

**Testing**: Vitest（`pnpm --filter dsh-plugin-practical-tool-bundle check` / `full-check`）与隔离真机测试（`packages/practical-tool-bundle/rdt/browser-test.ts`）

**Target Platform**: Windows、macOS、Linux（DSH 宿主侧 Node.js 进程）

**Project Type**: DSH 插件单包模块（`packages/practical-tool-bundle` 宿主端 `agent-optimization` 行）

**Performance Goals**: 祖先忽略判定 < 2ms；常规及 pnpm `node_modules` 显式 `path` 软链发现 < 20ms；避免 `.pnpm` 互链导致的重复遍历膨胀。

**Constraints**: 零新增工具参数；不破坏宿主 `origin` 溢写契约、远程主机回退与工具影子引用稳定；不触发 Windows 32 KiB 命令行参数长度上限；单测完全自封闭（不依赖宿主机 `~/.gitconfig` 或本机绝对路径）。

**Scale/Scope**: 变更集中在 `packages/practical-tool-bundle` 的 `src/better-search/`、`tests/better-search.test.ts`、`docs/` 与 `rdt/`。

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 检查项 | 依据 | 状态 | 说明 |
| --- | --- | --- | --- |
| I. 宿主依赖版本 | `.specify/constitution.md` | PASS | 不修改任何依赖版本或 `package.json`，不新增外部依赖 |
| II. 测试原则 | `.specify/constitution.md` / `docs/testing.md` | PASS | 全部新增纯函数与搜索流程配自封闭边界单测；不测静态文案原文；真机 E10/E12 覆盖真实宿主 ripgrep 行为 |
| III. 文档结构 | `.specify/constitution.md` / `docs/documentation.md` | PASS | 同步更新 `packages/practical-tool-bundle/docs/how-it-works.md`、`docs/known-risks.md`、`rdt/cases.md` |
| IV. 质量门禁 | `.specify/constitution.md` | PASS | 交付前运行 `pnpm --filter dsh-plugin-practical-tool-bundle full-check` 并保持退出码为 0 |
| V. 公开引用 | `.specify/constitution.md` | PASS | 仅使用仓库相对路径与公网 URL，无本机绝对路径 |
| VI. 前端 UI 风格 | `.specify/constitution.md` | N/A | 无前端 UI 变更 |
| VII. 脚本规范与输出克制 | `.specify/constitution.md` / `docs/scripts.md` | PASS | 不新增仓库脚本；真机用例保持既有结构与输出克制 |
| VIII. 工具变更性能与引用稳定 | `.specify/constitution.md` | PASS | `src/better-search/index.ts` 的合批、自写入屏蔽、源快照与引用复用逻辑不变；保留单测与真机 E1/E9/E11 回归 |
| 包专属约束 | `packages/practical-tool-bundle/AGENTS.md` | PASS | 变更收敛于 Agent 优化行内 `better-search` 能力，同步维护包文档与真机用例清单 |

Phase 1 设计完成后复检：全部条款 PASS，无违规项。

## Project Structure

### Documentation (this feature)

```text
specs/008-better-search-pnpm/
├── spec.md              # 需求规格
├── research.md          # 仓库调研与技术决策
├── plan.md              # 本文件
├── quickstart.md        # 端到端验收步骤
└── tasks.md             # 任务拆分（/speckit-tasks 生成）
```

### Source Code (repository root)

```text
packages/practical-tool-bundle/
├── src/
│   ├── better-search/
│   │   ├── index.ts          # 既有：会话作用域安装与影子引用复用（保持不变）
│   │   ├── tools.ts          # 修改：接入 ignore 与 symlinks、分批执行、更新工具描述与空结果提示
│   │   ├── ignore.ts         # 新增：祖先忽略规则加载、git worktree exclude 解析、祖先忽略与目录内规则评估
│   │   └── symlinks.ts       # 新增：显式 path 有界 BFS 软链子目录发现、循环/悬空/内部互链去重、argv 分批构造
│   └── sidebar-file-tools/
│       └── dir-search.ts     # 既有复用：parseGitignoreFile、matchGitignoreRules、VCS_METADATA_NAMES
├── tests/
│   └── better-search.test.ts # 修改：补充 ignore、symlinks、batching 与端到端 search 边界单测
├── docs/
│   ├── how-it-works.md       # 修改：更新「更好的 grep & glob」行为说明
│   └── known-risks.md        # 修改：更新符号链接与忽略规则说明
└── rdt/
    ├── browser-test.ts       # 修改：扩展 E10 与 E12 覆盖 pnpm 与非 node_modules 软链集合及被忽略目录 grep
    └── cases.md              # 修改：同步更新 E10 与 E12 断言清单
```

**Structure Decision**: 将新增逻辑按职责拆分为 `ignore.ts`（忽略规则判定）与 `symlinks.ts`（软链子目录发现与 argv 分批），由 `tools.ts` 编排调用，直接复用同包 `src/sidebar-file-tools/dir-search.ts` 的纯 Node gitignore 规则解析器，不引入新依赖、不修改 `index.ts` 的影子生命周期与宿主入口清单。

## Function Boundary Checklist

| 模块与函数 | 职责 | 单元测试覆盖边界 |
| --- | --- | --- |
| `ignore.ts`: `shouldDisableParentIgnore(targetRoot)` | 判定显式目录 `targetRoot` 是否被祖先 `.gitignore`/`.ignore`/`.rgignore`/`.git/info/exclude` 排除，或经软链跨越所属 Git 仓库根 | 常规受追踪目录返回 `false`；被根 `.gitignore` 排除的目录及其深层子目录（如 `deps/pkg`、`node_modules/.pnpm`、`packages/app/dist`）返回 `true`；否定规则 `!build/keep/` 恢复不被忽略时返回 `false`；`.git/info/exclude` 与 git worktree `.git` 文件；非 Git 目录的 `.ignore`/`.rgignore`；跨仓库软链目标返回 `true` |
| `ignore.ts`: `loadDirectoryIgnoreRules(dir, includeAncestors)` | 为 `grep` 的软链发现加载当前对 `dir` 生效的忽略规则（`includeAncestors = false` 时仅读 `dir` 自身及子目录规则） | `includeAncestors = false` 时跳过父 `.gitignore` 但遵守 `dir/.gitignore`；`includeAncestors = true` 时继承父 `.gitignore` 跳过常规目录下的 `node_modules/` |
| `symlinks.ts`: `discoverSymlinkSubdirs(targetRoot, options)` | 在显式 `path` 目录内执行两级优先有界 BFS，返回应传入 ripgrep 的软链子目录相对路径列表 | 直接软链（`libs/shared`、`node_modules/pkg`）；分组子目录软链（`node_modules/@scope/pkg`、`libs/group/sub`）；软链内嵌套软链；可见软链指向隐藏存储（`pkg -> .store/pkg`）保留；同可见度内部互链（`.pnpm/a/node_modules/b -> .pnpm/b/node_modules/b`）去重跳过；`pattern`/`include` 静态前缀显式命中内部软链时放行；循环软链（指向自身或祖先）跳过不挂起；悬空软链与软链文件跳过；`grep` 模式下跳过隐藏目录与生效忽略规则排除的目录；超预算扫描安全截断且优先覆盖非隐藏目录 |
| `symlinks.ts`: `batchSearchTargets(targets, maxArgvBytes)` | 将位置参数按字节预算切分为安全批次，避免超长命令行 | 空列表返回单批 `['.']`；小列表单批返回 `['.', ...targets]`；超出 `maxArgvBytes` 时拆分为多批且仅首批含 `'.'` |
| `tools.ts`: `buildBatchArgv(...)` / `search(...)` | 将 `noIgnoreParent` 与分批位置参数无损注入宿主 `buildGlobCommand`/`buildGrepCommand` 的 argv，执行并合并结果 | 缺省 `path` 不触发软链发现与 `--no-ignore-parent`；显式 `path` 无软链且未忽略时 argv 与原实现一致；`grep` 需屏蔽祖先忽略时在 `--` 前插入 `--no-ignore-parent`；多批结果合并去重并正确还原相对会话工作目录路径与工作区外绝对路径；部分失败诊断（exit 2）与非法正则报错语义不变；单文件 `path` 不触发目录软链发现 |

## Real-Device Verification Scenarios

隔离真机测试由 `packages/practical-tool-bundle/rdt/browser-test.ts` 的 E10、E11、E12（及回归 E1、E9）承载：

1. **E10 扩展**：在外部参考仓库中同时构造：
   - 带 `.gitignore`（排除 `node_modules/`、`vendor/`、`**/dist/`）的 Git 仓库；
   - pnpm 风格 `node_modules/pkg`（联接点指向 `.pnpm/pkg@1/node_modules/pkg`，包内含 `dist/built.js`）、作用域联接点 `node_modules/@scope/sub`、以及 `.pnpm` 内互相引用的依赖联接点；
   - 非 `node_modules` 软链集合目录 `libs/shared`（联接点指向外部目录）与被忽略目录 `vendor/third-party/dist/v.js`。
   - 断言：
     - `glob(path: "<external>/node_modules", pattern: "pkg/**")` 与 `glob(path: "<external>/node_modules/@scope", pattern: "**/*")` 命中逻辑路径；
     - `grep(path: "<external>/node_modules", pattern: "needle")`、`grep(path: "<external>/node_modules/pkg", pattern: "needle")` 与 `grep(path: "<external>/node_modules/.pnpm", pattern: "needle")` 命中包内 `dist/` 文件且无重复爆炸；
     - `glob(path: "<external>/libs", pattern: "**/*.ts")` 与 `grep(path: "<external>/libs", pattern: "needle")` 命中非 `node_modules` 软链子目录；
     - `grep(path: "<external>/vendor/third-party", pattern: "needle")` 命中 `dist/v.js`；
     - `grep(path: "<external>", pattern: "needle")` 仍遵守 `.gitignore` 跳过 `node_modules/`、`vendor/` 与 `dist/`。
2. **E11 / E12 / E1 / E9 回归**：确认关闭开关恢复宿主行为、展示会话调用全部通过、工具影子引用稳定且同步无回环。

## Complexity Tracking

无宪章违规项，无需额外偏离说明。
