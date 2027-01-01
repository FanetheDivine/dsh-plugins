# Research: 将仓库目录 `.dsh/` 重命名为 `.agents/`

## Repository Findings

- `.dsh/` 当前包含 28 个受 git 跟踪的文件，全部位于 `.dsh/skills/` 下，涵盖 `real-device-test`、`release` 与 11 个 `speckit-*` skill。
- `.dsh/skills/` 下有 8 个 CLI 脚本在 git 索引中带有 `100755` 可执行权限位：`real-device-test/scripts/{browser-test,gui-down,gui-up,register-workspace,run-test,setup-env}.ts` 与 `release/scripts/{wait-ci-run,wait-npm-version}.ts`。迁移时使用 `git mv` 可完整保留文件历史与权限位。
- 根级配置与脚本直接引用 `.dsh/`：
  - `tsconfig.scripts.json` 在 `include` 中包含 `.dsh/skills/*/scripts`。
  - `scripts/affected.ts` 在 `ROOT_TRIGGER_PREFIXES` 中包含 `.dsh/`。
  - `tests/rdt-isolation.test.ts` 与 `tests/rdt-mock-directive.test.ts` 从 `../.dsh/skills/real-device-test/scripts/` 导入被测模块。
- `.dsh/skills/` 内部引用：
  - `setup-env.ts` 在生成隔离 `mock-provider.ts` 时通过字符串替换把 `'../../../.dsh/skills/real-device-test/scripts/mock-directive.ts'` 重写为 `'./mock-directive.ts'`。
  - `rdt-lib.ts`、`setup-env.ts`、`run-test.ts`、`browser-test.ts`、`gui-up.ts`、`gui-down.ts`、`register-workspace.ts`、`wait-ci-run.ts`、`wait-npm-version.ts` 在用法说明或报错提示中输出 `node .dsh/skills/...`。
  - `real-device-test/SKILL.md`、`real-device-test/references/{cases,pitfalls}.md` 与 `release/SKILL.md` 包含 `.dsh/skills/` 路径与命令示例。
- 各插件包引用（覆盖全部 6 个包：`better-mcp`、`lark-bridge`、`meta-tools`、`practical-tool-bundle`、`skill-folder`、`template`）：
  - 各包 `rdt/` 下的 `env-config.ts`、`run-test.ts`、`browser-test.ts`、`mock-provider.ts` 从 `../../../.dsh/skills/real-device-test/scripts/` 导入类型或函数，并在帮助与报错文本中引用 `node .dsh/skills/real-device-test/scripts/...`。
  - 各包 `rdt/{cases,pitfalls}.md` 包含 `node .dsh/skills/real-device-test/scripts/...` 命令示例。
  - 全部 6 个包的 `tests/package-pack.test.ts` 在 `FORBIDDEN_PREFIXES` 中列出 `'.dsh/'`。
  - `packages/{better-mcp,meta-tools,skill-folder,template}/docs/known-risks.md` 链接到 `../../../.dsh/skills/real-device-test/SKILL.md`。
  - `packages/template/docs/how-it-works.md` 第 215 行链接到 `../.dsh/skills/release/SKILL.md`，相对层级少两级，正确目标为 `../../../.agents/skills/release/SKILL.md`。
- 根级文档与配置引用：
  - `AGENTS.md`、`README.md`、`docs/development.md`、`docs/scripts.md`、`docs/testing.md`、`.specify/worktree-config.yml` 引用 `.dsh/skills/` 或 `.dsh`。
- 必须保留原样的非仓库目录 `.dsh` 引用：
  - 宿主机用户配置目录 `~/.dsh`：`rdt-lib.ts`、`register-workspace.ts`、`tests/rdt-isolation.test.ts`、`packages/lark-bridge/src/{config.ts,lark-super-agent/bridge.ts}`、`packages/practical-tool-bundle/src/restart/index.ts`，以及各文档与 `pitfalls.md` 中说明本机 `~/.dsh` 隔离与日志路径的条款。
  - 宿主技能优先级语义注释：`packages/practical-tool-bundle/src/claude-skills/provider.ts` 第 24 行说明宿主 `.dsh/skills`、`.claude/skills` 与 `.agents/skills` 的固定优先级顺序。
- 宪章与测试约束：
  - 涉及 `scripts/affected.ts`、根级测试、根级脚本配置及全部 6 个包的 `rdt/` 与 `tests/package-pack.test.ts`，交付前需通过全仓 `pnpm full-check`。
  - 无任何插件 `src/` 业务代码、前端 UI 或前后端 HTTP 通信变更，不触发前端/通信隔离真机测试门禁。
  - `packages/practical-tool-bundle/AGENTS.md` 的专属约束仅针对工具变更与宿主 `glob`/`grep` 替换，本需求不触及。

## Technical Decisions

### Decision 1: 使用 `git mv .dsh .agents` 执行目录重命名

- **Decision**: 通过单次 `git mv .dsh .agents` 迁移整个目录。
- **Rationale**: 保留全部 28 个文件的 Git 变更历史与 8 个 CLI 脚本的 `100755` 可执行权限位，且避免在 Windows 上因复制新建丢失权限位或行尾格式。
- **Alternatives considered**: 手动创建 `.agents/` 后逐文件复制并删除 `.dsh/`，但易丢失 `100755` 索引位并产生多余的增删 diff。

### Decision 2: 逐文件精准更新仓库目录引用，隔离宿主机 `~/.dsh` 语义

- **Decision**: 按前期全仓 `git grep` 清单分类修改指向仓库 `.dsh/` 的导入、配置、帮助输出、打包黑名单与文档链接，保留全部 `~/.dsh` 与宿主技能优先级注释。
- **Rationale**: 仓库内同时存在 `.dsh/`（仓库技能目录）、`~/.dsh`（宿主运行时主目录）与 `.dsh-sft-*`/`.dsh-lark-*`（样式与临时文件前缀），精准分类修改可杜绝误替换导致的运行时与测试回归。
- **Alternatives considered**: 全仓正则批量替换 `.dsh` 为 `.agents`，但会破坏宿主机隔离校验、`bridgeStatePath`、重启日志路径与 CSS 类名。

### Decision 3: `package-pack.test.ts` 与 `docs/testing.md` 用 `.agents/` 替代 `.dsh/`

- **Decision**: 在 6 个包的 `tests/package-pack.test.ts` `FORBIDDEN_PREFIXES` 与 `docs/testing.md` 排除清单中，将 `.dsh/` 更新为 `.agents/`。
- **Rationale**: 打包防线校验的是当前仓库内部目录不被打入发布包，同步目录名与 `AGENTS.md` 只描述当前状态的写作规范保持一致。
- **Alternatives considered**: 同时保留 `.dsh/` 与 `.agents/`，会在文档与测试中残留已移除的目录名。

