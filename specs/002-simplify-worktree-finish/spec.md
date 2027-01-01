# Feature Specification: 精简 `speckit-worktree-finish` Skill 文档

**Feature Branch**: `docs/002-simplify-worktree-finish`

**Created**: 2027-01-01

**Status**: Draft

**Input**: User description: "精简 `.agents/skills/speckit-worktree-finish/SKILL.md`"

## Scope & Affected Packages

- **根工作区**：仅修改 `.agents/skills/speckit-worktree-finish/SKILL.md`。
- **涉及插件包**：无。本次变更不涉及任何插件包源码、前端 UI 或运行时通信。

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Agent 高效读取并准确执行 `speckit-worktree-finish` 流程 (Priority: P1)

执行交付或放弃收尾流程的 Agent 加载 `.agents/skills/speckit-worktree-finish/SKILL.md`，在更短的文档篇幅内直接获取完整的前置校验、交付步骤、PR 轮询终态处理、放弃模式与清理步骤，无需跨段落反复对照重复规则。

**Why this priority**: 该 skill 负责高风险的 PR 交付与 worktree 清理流程。精简冗余篇幅可降低上下文占用与阅读干扰，同时完整保留所有脚本调用、退出码分支与安全防线。

**Independent Test**: 审阅精简后的 `.agents/skills/speckit-worktree-finish/SKILL.md`，逐项核对前置条件、Deliver Mode、PR 轮询令牌表、Abandon Mode、Cleanup 及 `.specify/scripts/` 全部脚本调用与退出码，再运行 `pnpm check:root` 验证仓库检查通过。

**Acceptance Scenarios**:

1. **[Unit: Function I/O]** **Given** `.agents/skills/speckit-worktree-finish/SKILL.md` 已完成精简，**When** 核对文档内容与 `.specify/scripts/` 中 6 个收尾脚本的接口约定，**Then** 全部脚本均以 `node .specify/scripts/<name>.ts` 形式出现，全部退出码与 10 类轮询令牌（`MERGED`、`FAILED`、`CHECKS_FAILED`、`CONFLICTING`、`BEHIND`、`FEEDBACK`、`DRAFT`、`BASE_MISMATCH`、`BLOCKED`、`CLOSED` 及 `ERROR:`）均有唯一且明确的处理规则。
2. **[Unit: Function I/O]** **Given** 仅修改 `.agents/skills/speckit-worktree-finish/SKILL.md` 及本 feature 的 `specs/` 文件，**When** 运行 `pnpm check:root` 与 `pnpm affected -- --base origin/main`，**Then** `pnpm check:root` 退出码为 0，且受影响范围仅包含根级检查。

---

### Edge Cases

- `wait-pr-checks.ts` 在所有检查通过且未合并时以退出码 0 结束并输出 `PASS`，需继续进入 `wait-pr-merge.ts`；输出 `MERGED` 时直接进入 Cleanup。
- `wait-pr-checks.ts` 与 `wait-pr-merge.ts` 对失败检查输出的令牌名分别为 `FAILED` 与 `CHECKS_FAILED`，合并令牌表时 MUST 同时保留两个令牌名。
- `BASE_MISMATCH` 与 `CLOSED` 在 `wait-pr-merge.ts` 中会附带后缀信息（如分支名或时间戳），令牌说明 MUST 兼容前缀匹配。
- Deliver 模式下 `finish-worktree.ts` 拒绝删除（未提交变更、未推送提交或合并状态异常）时，MUST 保留原 worktree 并禁止强制删除。
- 仓库根目录无 `CHANGELOG.md`，仅各插件包存在 `packages/<pkg>/CHANGELOG.md`，交付门禁说明 MUST 准确指向受影响包的 `CHANGELOG.md`。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `.agents/skills/speckit-worktree-finish/SKILL.md` MUST 保留 YAML frontmatter（`name: speckit-worktree-finish` 与 `description`）及全仓库 `speckit-*` skill 一致的简洁英文指令风格。
- **FR-002**: 文档 MUST 合并 `wait-pr-checks.ts` 与 `wait-pr-merge.ts` 的重复令牌处理说明为单一共享规则表，同时保留“从 Step 2 重启前先拉取并合入 `origin/<BRANCH_NAME>` 外部提交”的前置要求与全部终态令牌的准确行为。
- **FR-003**: 文档 MUST 删除未使用的 `FEATURE_DIR` 变量定义与 Cleanup 中重复的 `MAIN_WORKTREE` 解释，同时保留主工作区拦截与分支末段 `^[0-9]{3,}-` 校验。
- **FR-004**: 文档 MUST 完整保留 Deliver Mode 的显式用户验收前提、`.specify/constitution.md` Principles II/IV 门禁、受影响包 `packages/<pkg>/CHANGELOG.md` 的 `## Unreleased` 检查、`sync-baseline.ts`、`pnpm format` + Conventional Commit、`check-spec-number.ts`、PR 创建与 `<PR>` 复用、单并发无超时后台轮询、禁止 Agent 自行合并 PR 等规则。
- **FR-005**: 文档 MUST 完整保留 Abandon Mode 触发词（`abandon`、`放弃`、`中断`）、用户确认要求、`finish-worktree.ts --abandon` 的 exit 5 `WARNINGS` 汇报，以及 Cleanup 阶段切回 `MAIN_WORKTREE`、`sync-main.ts --json --prepare`、`finish-worktree.ts` 拒绝删除时的安全禁令与最终汇报字段。
- **FR-006**: 文档中全部脚本调用 MUST 遵循 `docs/scripts.md` 的 `node .specify/scripts/<name>.ts` 规范，全部路径引用 MUST 遵循 `.specify/constitution.md` 原则 V。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `.agents/skills/speckit-worktree-finish/SKILL.md` 总行数压缩至 65 行以内，无重复令牌段落与未使用变量定义。
- **SC-002**: 逐项核对确认 6 个收尾脚本、全部退出码分支、全部 PR 轮询令牌与 3 条安全禁令（主工作区拦截、禁止自行合并 PR、禁止强制移除被拒 worktree）100% 保留。
- **SC-003**: `pnpm check:root` 以退出码 0 通过。

## Assumptions

- 精简目标聚焦于消除重复与冗余措辞，不改动 `.specify/scripts/` 下任何脚本实现，也不改变交付或放弃流程的行为语义。
- 文档语言保持英文，与 `.agents/skills/speckit-*/SKILL.md` 全套 skill 保持一致。
- 将 `CHANGELOG.md` 措辞收紧为受影响包的 `packages/<pkg>/CHANGELOG.md`（仅在涉及插件包变更时适用），与本仓库 monorepo 实际文件结构对齐。
- 本次变更仅涉及根级 skill Markdown 文档，无插件运行时代码、前端 UI 或 HTTP 通信改动，不适用 `[Real-Device: DSH]` 隔离真机验证。
