# Research: 精简 `speckit-worktree-finish` Skill 文档

## Repository Findings

- 目标文件位于 `.agents/skills/speckit-worktree-finish/SKILL.md`，当前共 93 行。同仓库其余 10 个 `speckit-*` skill 文档均为 26 至 43 行，均采用简洁英文指令风格。
- 主要冗余点：
  - Step 6（`wait-pr-checks.ts`）与 Step 7（`wait-pr-merge.ts`）重复列出 8 个相同的 PR 轮询终态令牌处理规则及外部提交同步前提，共占 28 行。
  - Preconditions 定义了 `FEATURE_DIR=specs/<segment>/`，全文后续步骤未引用该变量。
  - Cleanup Step 1 重复解释 `MAIN_WORKTREE` 的解析来源，该定义已在 Preconditions 给出。
  - Deliver Mode 与 Cleanup 中存在可压缩的命令注释与重复错误退出表述。
- 脚本与令牌核对（位于 `.specify/scripts/`）：
  - `sync-baseline.ts`：退出码 `0`、`3`（合并冲突）、`1`（错误）；JSON 字段包含 `MERGED`、`LOCKFILE_CHANGED`。
  - `check-spec-number.ts`：退出码 `0`、`4`（编号冲突，输出 `CONFLICTS`）、`1`（错误）。
  - `wait-pr-checks.ts`：输出 `PASS`、`MERGED` 及异常令牌 `FAILED`、`CONFLICTING`、`BEHIND`、`FEEDBACK`、`DRAFT`、`BASE_MISMATCH`、`CLOSED`、`ERROR:`。
  - `wait-pr-merge.ts`：输出终态令牌 `MERGED`、`CLOSED <closedAt>`、`BASE_MISMATCH <branch>`、`CONFLICTING`、`DRAFT`、`BEHIND`、`FEEDBACK`、`CHECKS_FAILED`、`BLOCKED` 及错误前缀 `ERROR:`。
  - `sync-main.ts --json --prepare`：输出 `STASHED`、`TEMP_BRANCH`。
  - `finish-worktree.ts`：支持 `--merged` 与 `--abandon`，退出码 `0`、`5`（含 `WARNINGS`）、`1`（错误，包含 deliver 模式下的未提交变更或未推送提交拒绝）。
- 仓库结构与文档核对：
  - 仓库根目录无 `CHANGELOG.md`，各插件包分别维护 `packages/<pkg>/CHANGELOG.md`（共 6 个包）。
  - `scripts/affected.ts` 将 `.agents/` 变更归类为根级校验（`runRoot: true`、`packages: []`），不涉及插件包源码或前端构建。
  - `.specify/constitution.md` 原则 V 要求仅使用仓库相对路径与公网 URL；原则 VII 与 `docs/scripts.md` 要求脚本调用示例统一写作 `node <仓库相对路径>.ts`。
  - `docs/development.md` 仅通过链接与一句话摘要引用 `speckit-worktree-finish`，未复述其内部步骤，无需同步改动。

## Technical Decisions

### Decision 1: 合并 `wait-pr-checks.ts` 与 `wait-pr-merge.ts` 的令牌处理

- **Decision**: 保留 Step 6（CI 轮询）与 Step 7（合并轮询）的独立执行顺序，将两步共用的令牌响应抽成紧邻其后的单一 Markdown 表格（`### PR Wait Tokens`）。
- **Rationale**: 两脚本共享 8 类令牌与“重启 Step 2 前先拉取 `origin/<BRANCH_NAME>` 外部提交”的前提，单表消除了约 20 行重复文本，且更便于 Agent 快速查表执行。
- **Alternatives considered**: 将两步合并为单个编号步骤——因 `DRAFT` 重启回 Step 6、`wait-pr-checks.ts` 通过后才进入 `wait-pr-merge.ts`，保留 6 与 7 两个独立步号可避免跳转目标歧义。

### Decision 2: `CHANGELOG.md` 路径表述

- **Decision**: 在 Step 1 写作 `packages/<pkg>/CHANGELOG.md`（when applicable）。
- **Rationale**: 仓库采用 monorepo，各插件包独立维护 `packages/<pkg>/CHANGELOG.md`，根目录无 `CHANGELOG.md`。
- **Alternatives considered**: 保留模糊的 `CHANGELOG.md`——容易误导 Agent 在根目录新建冗余文件。

