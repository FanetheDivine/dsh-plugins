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
