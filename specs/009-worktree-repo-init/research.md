# Research: Worktree 仓库初始化指引与命令约定

## Repository Findings

- `AGENTS.md` 的 `## 常用命令` 节列出高频仓库命令（根级检查、全仓检查与构建、单包开发与验证、受影响包计算、版本变更声明），采用无序列表格式，命令使用反引号包裹。
- `.agents/skills/speckit-worktree-create/SKILL.md` 定义创建特性 worktree 的 4 个步骤：确定分支类型与短名、运行 `.specify/scripts/sync-main.ts`、运行 `.specify/scripts/create-worktree.ts`、切换工作目录至 `WORKTREE_PATH` 并进入 `/speckit-specify`。该 skill 与所调用脚本均未包含仓库初始化步骤。
- `.specify/scripts/create-worktree.ts` 仅执行 git 同步、远程占号与 `git worktree add`，在已处于特性 worktree 内时返回 `IN_WORKTREE=true` 与 `CREATED=false` 并复用当前 worktree。
- 新建的嵌套 worktree（`worktrees/<NNN>-<short-name>`）初始不包含独立 `node_modules`，执行 `pnpm format`、`pnpm check:root` 或 `pnpm full-check` 等命令前需完成仓库初始化。
- `.specify/constitution.md` 原则 III 与 `tests/package-agents-docs.test.ts` 约束：
  - 根 `AGENTS.md`（L0）仅允许链接根 `docs/*.md`，禁止链接 `.agents/skills/` 或其他目录。
  - 全部 `.agents/skills/**/*.md` 须无断链且不含本机绝对路径。
  - 纯仓库流程与文档变更（`AGENTS.md`、`.agents/`）无需添加 `.changeset/*.md`。
- `.specify/constitution.md` 原则 IV 要求根级配置或流程变更通过全仓质量检查（`pnpm full-check` 或对应根级校验，交付前按规则验证）。
- `.specify/constitution.md` 原则 V 要求所有提交文件（含 `specs/`）仅使用仓库相对路径或公网 URL，禁止包含本机绝对路径。

## Technical Decisions

*(待 `/speckit-plan` 阶段补充)*
