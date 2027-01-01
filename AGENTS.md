# 项目说明

DSH 插件 Monorepo，要求 Node.js >= 24.9.0，使用 pnpm workspace 与 `catalog:` 管理多包依赖，用 TypeScript 开发，用 tsdown 构建，用 biome 检查代码质量，用 vitest 运行测试。

## 包含的包

| 目录 | 说明 |
| --- | --- |
| `packages/practical-tool-bundle` | 实用工具合集 |
| `packages/skill-folder` | 全局技能可视化分组与折叠 |
| `packages/better-mcp` | MCP 服务器可视化管理与懒加载 |
| `packages/meta-tools` | 工作区与会话元工具 |
| `packages/lark-bridge` | 用飞书连接 DSH |
| `packages/git-gui` | VS Code 风格 Git 图形化界面 |
| `packages/template` | 新插件参考示例与脚手架 |

## 常用命令

- 仓库初始化：`pnpm i`
- 根级检查：`pnpm check:root`、`pnpm lint`、`pnpm lint:fix`、`pnpm format`
- 全仓检查与构建：`pnpm check`、`pnpm build`、`pnpm full-check`
- 单包开发与验证：`pnpm --filter <pkg> dev`、`pnpm --filter <pkg> check`、`pnpm --filter <pkg> full-check`
- 受影响包计算：`pnpm affected -- --base origin/main`
- 版本变更声明：`pnpm changeset:add -- --pkg <pkg>:<patch|minor|major> --summary "<说明>"`、`pnpm changeset status`

# 文档索引

- [development.md](./docs/development.md)：本地开发、热更新、前端构建、CI 发布、依赖升级与文件地图。
- [testing.md](./docs/testing.md)：测试分层、类型检查、进出包事实与根级测试清单。
- [documentation.md](./docs/documentation.md)：多层文档归属与单向引用结构。
- [scripts.md](./docs/scripts.md)：脚本运行环境与仓库脚本清单。
- [i18n.md](./docs/i18n.md)：插件元数据、行元数据、图标与前端字典架构。
- [known-risks.md](./docs/known-risks.md)：全仓公共插件与 monorepo 已知风险。
- [template-conversion.md](./docs/template-conversion.md)：从 `packages/template` 新增插件包的步骤与模板维护说明。

# 主工作区

主工作区指仓库根目录的检出，即 `git worktree list` 的第一项。

- 主工作区 MUST 位于 `main` 分支，并保持干净：`git status --porcelain` 输出为空。
- 状态不满足上述约束时，先恢复再继续：未提交变更存入 stash，其他分支切回 `main`，未推送的提交保存在临时分支。
- 在主工作区只运行 `git fetch`、`git pull` 与以下可恢复的操作：
  - `git stash`
  - `git switch`
  - `git branch`
  - 目标提交已保存时的 `git reset --hard`
  - `git worktree remove`
  - `git branch -D`
- 任何变更 MUST 在 worktree 中进行，文档、配置、spec 与代码同样适用。

# 开发流程

收到需求、缺陷或其他变更要求时，立刻加载 `speckit-worktree-create` 并按下列步骤推进。

## 主流程

| 步骤 | skill | 说明 |
| --- | --- | --- |
| 1 | `speckit-worktree-create` |  |
| 2 | `speckit-specify` |  |
| 3 | `speckit-plan` |  |
| 4 | `speckit-tasks` |  |
| 5 | `speckit-analyze` | 按需；变更涉及范围广或改动较多时必做 |
| 6 | `speckit-implement` |  |
| 7 | `speckit-worktree-finish` | 用户验收或放弃后执行 |

## 关于 `issue` 的说明

`issue` 指当前 feature 在 `speckit-specify` 阶段之后出现的需求变更或实现缺陷，包括但不限于以下情形：

- 规格确认后，需要调整或新增需求
- 功能实现后，自测、用户或子代理发现缺陷

处理 `issue` 时 MUST 遵循 `speckit-intake` 的流程。

## 提交规则

- 每次 commit 前 MUST 运行 `pnpm format` 格式化代码。
- 主流程中产生文件变更的每个步骤结束后 MUST commit。
- `tasks.md` 的每个实施阶段 MUST 对应一个 commit，包含本阶段产出与对应任务的 `[X]` 勾选。
- 已提交的 commit 禁止使用 `git reset` 或交互式 rebase 抹除。

# 写作规范

适用于所有由 AI 产出的文档、注释、spec、plan、提交说明与回复。

- 简洁优先。只写必要信息，删除铺垫、重复和流水账。
- 用读者熟悉的词。沿用代码、宿主文档和业界的现有名称，不自造术语。
- 一句话只讲一件事。内容超过一行时拆成有序列表、无序列表或表格。
- 直接写结论。少用括号和破折号补充解释，需要补充时另起一句。
- 用肯定句描述应该怎样做。
- 只描述当前状态，不写新旧对比或变更过程。
