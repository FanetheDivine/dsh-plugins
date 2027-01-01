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

### Decision 1: 根 `AGENTS.md` 中仓库初始化命令的归属与格式

- **Decision**: 在根 `AGENTS.md` 的 `## 常用命令` 节首位添加 `- 仓库初始化：\`pnpm i\``。
- **Rationale**: 仓库初始化是进入新建 worktree 后首个执行的常用命令，置于 `## 常用命令` 首条便于 Agent 快速定位，且格式与其余命令条目完全一致；不包含任何指向 `.agents/skills/` 的链接，满足 L0 单向文档层级约束。
- **Alternatives considered**:
  - 在 `docs/development.md` 单独记录而不写入 `AGENTS.md`：新会话默认加载 `AGENTS.md`，不写入根入口会增加额外跳转成本，且不符合用户明确要求。

### Decision 2: `speckit-worktree-create` 的步骤编排与解耦方式

- **Decision**: 在 `.agents/skills/speckit-worktree-create/SKILL.md` 将原第 4 步拆分为三步：切换工作目录至 `WORKTREE_PATH`（第 4 步）、在 `WORKTREE_PATH` 执行仓库初始化（第 5 步）、报告 `BRANCH_NAME` 与 `WORKTREE_PATH` 并进入 `/speckit-specify`（第 6 步）。第 5 步按项目约定（如 `AGENTS.md` 声明的仓库初始化命令）执行，复用已初始化 worktree 时跳过，初始化失败时报错并停止。
- **Rationale**: 将「初始化仓库」作为独立步骤且不硬编码 `pnpm i`，允许各仓库或后续演进在初始化阶段承载除安装依赖外的其他准备工作；仅改动 skill 指引而非 `.specify/scripts/create-worktree.ts`，使脚本保持纯 git 职责且仅依赖 `node:*` 内置模块。
- **Alternatives considered**:
  - 在 `.specify/scripts/create-worktree.ts` 内硬编码调用 `pnpm install`：与包管理器耦合，无法表达非依赖下载类的自定义初始化动作，且会改变现有脚本的轻量 git 边界。
