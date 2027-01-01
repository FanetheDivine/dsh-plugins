# Feature Specification: 将仓库目录 `.dsh/` 重命名为 `.agents/`

**Feature Branch**: `chore/001-rename-dsh-to-agents`

**Created**: 2027-01-01

**Status**: Draft

**Input**: User description: "@E:\Git\dsh-plugins\.dsh/ 改名为.agents"

## Scope & Affected Packages

- **根工作区**：`.dsh/` 重命名为 `.agents/`，同步更新 `tsconfig.scripts.json`、`scripts/affected.ts`、`tests/`、`AGENTS.md`、`README.md`、`docs/` 与 `.specify/worktree-config.yml`。
- **涉及插件包**：全部 6 个包（`packages/better-mcp`、`packages/lark-bridge`、`packages/meta-tools`、`packages/practical-tool-bundle`、`packages/skill-folder`、`packages/template`）的 `rdt/`、`tests/package-pack.test.ts` 与 `docs/`。各包 `src/` 运行时源码保持不变。

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 仓库技能目录迁至 `.agents/` 且脚本与构建配置正常工作 (Priority: P1)

开发者与 DSH 宿主从 `.agents/skills/` 发现并加载仓库级 skill，同时通过 `node .agents/skills/...` 直接运行发版与真机测试脚本，且根级类型检查、受影响包检测与单元测试全部指向 `.agents/`。

**Why this priority**: 目录重命名后，若类型检查配置、导入路径、`setup-env.ts` 的 `mock-provider.ts` 路径重写规则或 `scripts/affected.ts` 未同步更新，根级校验、单测与真机脚本会立刻失效。

**Independent Test**: 运行 `pnpm check:root` 验证脚本类型检查、Biome 校验与根级单元测试通过，并对迁移后的 CLI 脚本执行 `--help` 检查确认输出指向 `.agents/skills/`。

**Acceptance Scenarios**:

1. **[Unit: Function I/O]** **Given** 仓库根目录下 `.agents/skills/` 完整承载原 `.dsh/skills/` 的全部文件且 `.dsh/` 已移除，**When** 运行 `computeAffected(['.agents/skills/release/SKILL.md'], PACKAGES)`，**Then** 返回 `runRoot: true`、`allPackages: false`、`packages: []`。
2. **[Unit: Function I/O]** **Given** `tests/rdt-isolation.test.ts` 与 `tests/rdt-mock-directive.test.ts` 从 `.agents/skills/real-device-test/scripts/` 导入被测模块，**When** 运行 `pnpm test:root`，**Then** 全部单元测试通过，且隔离校验仍继续拦截宿主机 `~/.dsh` 路径。
3. **[Unit: Function I/O]** **Given** `packages/*/rdt/` 与 `.agents/skills/*/scripts/` 已更新相对导入与 `setup-env.ts` 的 `mock-directive.ts` 重写规则，**When** 运行 `pnpm typecheck:root`，**Then** `tsconfig.scripts.json` 与 `tsconfig.test.json` 零报错通过。

---

### User Story 2 - 各包真机脚手架、打包防线与全仓文档同步指向 `.agents/` (Priority: P2)

维护者查阅仓库文档、包文档与真机测试说明时，所有仓库技能路径与命令示例一致指向 `.agents/skills/`，且 6 个包的 `package-pack` 回归测试将 `.agents/` 列为禁止进包的仓库内部目录。

**Why this priority**: 保持文档链接、命令示例与打包防线同步，防止开发者执行失效路径或将 `.agents/` 误打入发布包。

**Independent Test**: 运行全仓 `pnpm full-check`，并检索仓库确认除宿主机 `~/.dsh` 与宿主技能优先级语义注释外，不再残留指向仓库 `.dsh/` 的路径引用。

**Acceptance Scenarios**:

1. **[Unit: Function I/O]** **Given** 全部 6 个包的 `tests/package-pack.test.ts` 已在 `FORBIDDEN_PREFIXES` 中声明 `.agents/`，**When** 运行全仓 `pnpm full-check`，**Then** 6 个包的 `package-pack` 测试与 `check` 全部通过。
2. **[Unit: Function I/O]** **Given** 根级与各包文档、`SKILL.md` 及脚本帮助文本已更新，**When** 检索仓库内所有引用仓库目录的 `.dsh` 路径，**Then** 匹配数为 0，且文档中指向 `.agents/skills/` 的相对链接均可解析到实际存在的文件。

---

### Edge Cases

- 宿主机用户主目录 `~/.dsh`（`DSH_HOME` 默认值、隔离校验目标与重启日志目录）属于宿主运行时约定，重命名仓库目录时 MUST 保持 `~/.dsh` 不变。
- `packages/practical-tool-bundle/src/claude-skills/provider.ts` 中注释描述宿主扫描 `.dsh/skills`、`.claude/skills` 与 `.agents/skills` 的优先级顺序，属于宿主协议说明，MUST 保持不变。
- `.agents/skills/` 下原有的 8 个可执行 CLI 脚本 MUST 保留 Git 索引 `100755` 权限位与 LF 行尾。
- `packages/template/docs/how-it-works.md` 中指向 `release/SKILL.md` 的相对链接层级须修正为 `../../../.agents/skills/release/SKILL.md`，确保链接有效。
- `setup-env.ts` 复制各包 `mock-provider.ts` 到隔离 profile 目录时，字符串替换目标须同步更新为 `'../../../.agents/skills/real-device-test/scripts/mock-directive.ts'`，避免隔离环境下找不到 `mock-directive.ts`。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 仓库根目录下的 `.dsh/` MUST 重命名为 `.agents/`，完整保留其下全部目录结构、文件内容与 8 个 CLI 脚本的 Git `100755` 可执行位，并移除 `.dsh/`。
- **FR-002**: 根级配置与脚本（`tsconfig.scripts.json`、`scripts/affected.ts`）MUST 将 `.dsh/` 路径配置更新为 `.agents/`，并在 `tests/affected.test.ts` 中补充 `.agents/` 变更触发根级校验的纯函数单测。
- **FR-003**: 根级单元测试（`tests/rdt-isolation.test.ts`、`tests/rdt-mock-directive.test.ts`）与全部 6 个插件包的 `packages/*/rdt/*.ts` MUST 将导入路径、帮助文案与报错提示中的 `.dsh/skills/` 更新为 `.agents/skills/`。
- **FR-004**: `.agents/skills/real-device-test/scripts/setup-env.ts` MUST 将 `mock-provider.ts` 导入重写规则及命令提示输出更新为 `.agents/skills/`；`.agents/skills/` 下其余脚本的帮助文案与报错提示 MUST 同步更新为 `.agents/skills/`。
- **FR-005**: 全部 6 个插件包的 `tests/package-pack.test.ts` MUST 将 `FORBIDDEN_PREFIXES` 中的 `.dsh/` 更新为 `.agents/`，对应 `docs/testing.md` 排除清单同步更新为 `.agents`。
- **FR-006**: 仓库全部文档与配置注释（`AGENTS.md`、`README.md`、`docs/development.md`、`docs/scripts.md`、`docs/testing.md`、`.specify/worktree-config.yml`、`.agents/skills/*/SKILL.md`、`.agents/skills/real-device-test/references/*.md`、`packages/*/rdt/*.md`、`packages/*/docs/*.md`）中指向仓库 `.dsh/` 目录的路径、命令示例与 Markdown 链接 MUST 更新为 `.agents/` 且保持链接有效。
- **FR-007**: 所有指向宿主机运行时目录 `~/.dsh` 的代码、测试与文档说明，以及 `packages/practical-tool-bundle/src/claude-skills/provider.ts` 中关于宿主技能优先级的注释，MUST 保持原样。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `.agents/skills/` 下包含原 `.dsh/skills/` 的全部 28 个文件且原有 8 个 CLI 脚本均为 `100755`，仓库根目录不存在 `.dsh/`。
- **SC-002**: 仓库内不再存在指向仓库 `.dsh/` 目录的路径引用，所有宿主机 `~/.dsh` 引用与宿主技能优先级注释保持完整。
- **SC-003**: 全仓 `pnpm full-check` 以退出码 0 通过，涵盖根级 `typecheck:root`、Biome lint、根级 vitest 单测及全部 6 个包的 `full-check`。
- **SC-004**: `.agents/skills/` 下全部可执行 CLI 脚本支持 `--help` 正常退出并输出 `.agents/skills/` 路径。

## Assumptions

- DSH 宿主原生支持从仓库 `.agents/skills/` 目录发现并加载项目级 skill。
- 各包 `tests/package-pack.test.ts` 的 `FORBIDDEN_PREFIXES` 用 `.agents/` 替代 `.dsh/`，与仓库当前目录结构保持一致。
- `docs/development.md` 第 30 行的 HMR 点目录忽略示例同步改用 `.agents` 作为示例，保持文档口径统一。
- 本次变更不修改任何插件 `src/` 运行时代码、前端 UI 或前后端 HTTP 通信，因此无需执行前端/通信类隔离真机端到端测试（`[Real-Device: DSH]` 不适用）。
