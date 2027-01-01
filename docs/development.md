# 开发

## 环境要求

- Node.js >= 24.9.0（CI 使用 Node 24）。
- pnpm 11（仓库根 `package.json` 的 `packageManager` 声明精确版本）。

## 本地加载

在开发单个插件包时，有两种本地加载方式：

### 方式一：监听构建并直接指向产物

1. 运行 `pnpm --filter <pkg> dev`，tsdown 监听 `packages/<dir>/src/` 并重建未压缩的 `dist/` 产物。
2. 在目标 profile 的 `cordis.patch.yml` 中加入插件行：

```yaml
- insert:
    - id: dsh-plugin-<dir>-dev
      name: file:///<repo>/packages/<dir>/dist/index.mjs
```

### 方式二：通过 DSH CLI 安装本地目录

```sh
pnpm --filter <pkg> build
dsh plugin add <repo>/packages/<dir>
```

前端部分无需额外的插件行。宿主读到包的 `dsh.client` 声明后加载 `dist/client.js`。修改前端代码后重建并刷新页面。

## 热更新

在 profile 的 `cordis.patch.yml` 启用 `hmr` 并监听目标包的 `dist`：

```yaml
- id: hmr
  disabled: false
  config:
    root: ["<repo>/packages/<dir>/dist"]
    ignored: ["**/node_modules"]
```

- 修改补丁后运行中的 profile 会自动重新应用补丁，无需重启 DSH。
- 插件行指向新路径时同时修改 `id`，确保宿主加载新路径的模块。
- 仓库路径含 `.agents` 等点目录时，移除默认的 `**/.*` 忽略规则。

## 构建架构

各插件包的 `tsdown.config.ts` 通常包含两组构建：

| 构建组 | 入口 | 产物 |
| --- | --- | --- |
| 宿主 | `src/index.ts`（多行插件含多个子入口） | `dist/index.mjs`（及各子入口 `.mjs`） |
| 浏览器 | `src/client/index.ts`（含可选按需分包） | `dist/client.js`（及各 `dist/client.*.js`） |

- 浏览器组通过 banner/footer/intro 包装为 `window.__ModuleLoader__.load({ id, factory })` 闭包工厂。
- `PLATFORM_MODULES` 声明宿主冻结模块表提供的浏览器模块，构建时保持 external，其余前端依赖内联。
- 上游类型包（`packages/meta-tools`）额外通过 `pnpm build:types` 生成 `dist/` 与 `dist/client/` 的 `.d.ts` 类型声明供下游插件引用；其余终端插件包的 `build` 启用 `tsdown --minify` 且仅产出运行代码。

## 命令参考

| 命令 | 作用 |
| --- | --- |
| `pnpm check:root` | 根级脚本与测试类型检查、全仓 Biome lint 与根级单测 |
| `pnpm check` | 运行 `check:root` 与全仓各包 `check` |
| `pnpm build` | 全仓各包压缩构建 |
| `pnpm full-check` | 运行 `check:root` 与全仓各包 `full-check`（含构建与 `test:dist`） |
| `pnpm --filter <pkg> dev` | 单包监听构建（未压缩） |
| `pnpm --filter <pkg> check` | 单包类型检查、lint 与 `test:code` |
| `pnpm --filter <pkg> full-check` | 单包完整校验（含压缩构建与 `test:dist`） |
| `pnpm --filter ...<pkg> full-check` | 目标包及其全部下游依赖方的联动完整校验 |
| `pnpm affected -- --base origin/main` | 按变更路径与 workspace 依赖图计算受影响包清单 |
| `pnpm lint` / `pnpm lint:fix` / `pnpm format` | 全仓 Biome 检查、修复与格式化 |
| `pnpm changeset:add -- --pkg <pkg>:<patch\|minor\|major> --summary "<说明>"` | 非交互新增 `.changeset/<slug>.md` 变更声明 |
| `pnpm changeset` / `pnpm changeset status` | 交互式新增 changeset 或查看待发布版本规划 |
| `pnpm version-packages` / `pnpm release:publish` | 汇总 `.changeset/*.md` 升版并更新各包 `CHANGELOG.md`，或按拓扑顺序批量 OIDC 发布 |

## CI 与发布

- `.github/workflows/ci.yml`：监听 `pull_request`、`merge_group` 与 `workflow_dispatch`，声明最小权限 `contents: read`、按事件区分取消策略的 `concurrency` 及各 job `timeout-minutes`。`detect` job 运行 `scripts/affected.ts` 计算受影响范围（含上游依赖反向传导、删包目录全仓兜底与 `.changeset/` 根级校验），将受影响包与待发布 changeset 写入 `$GITHUB_STEP_SUMMARY`，并行执行受影响包的 `full-check` 并汇总至 `CI` 状态 job。
- `.github/workflows/publish.yml`：监听 `push`（`main`）与 `workflow_dispatch`，串行 `concurrency` 执行 `changesets/action@v1`（`createGithubReleases: false`，不创建 git tag 或 GitHub Release）。当 `main` 存在未消费的 `.changeset/*.md` 时自动维护 `Version Packages` PR（汇总版本号、联动依赖它的下游包并更新各包 `CHANGELOG.md`）；合并该 PR 后调用 `pnpm release:publish`（`node scripts/changeset-publish.ts`），按 workspace 依赖拓扑顺序跳过已上线版本（`scripts/publish-guard.ts`），对每个待发包执行上游构建与 `full-check`，经 `pnpm pack` 解析 `workspace:*` 与 `catalog:` 并校验 tarball manifest 无残留，由 Node 24 自带的 `npm publish <tarball>` 通过 OIDC Trusted Publishing 发布。
- 使用 `changesets/action@v1` 自动创建 `Version Packages` PR 需在仓库 GitHub Settings 的 `Actions -> General -> Workflow permissions` 开启 `Allow GitHub Actions to create and approve pull requests`。

### 首次配置 npm Trusted Publishing

新建公开插件包首次发布到 npm 时，先完成一次初始包发布再绑定 Trusted Publisher：

1. 登录 npm：`npm login --auth-type=web`。
2. 在目标包目录打包并发布首个 `0.1.0` 版本，在 npmjs.com 创建包记录。
3. 绑定 GitHub Actions Trusted Publisher：

```sh
npm trust github <pkg-name> \
  --repo FanetheDivine/dsh-plugins \
  --file publish.yml \
  --allow-publish \
  -y
```

| 参数 | 值 |
| --- | --- |
| Repository | `FanetheDivine/dsh-plugins` |
| Workflow filename | `publish.yml` |
| Environment | 留空 |

4. 验证绑定结果：`npm trust list <pkg-name>`。绑定后 `publish.yml` 无需 `NPM_TOKEN` 密钥即可通过 OIDC 发布并自动附带 provenance。

## 依赖升级流程

升级全仓 `@deepseek-ai/dsh-*` 版本时的标准操作步骤：

1. 在根 `pnpm-workspace.yaml` 的 `catalog:` 中统一更新 `@deepseek-ai/*` 及传递 peer 依赖版本，同步更新 `minimumReleaseAgeExclude` 及声明了 `peerDependencies` 的包（如 `packages/practical-tool-bundle/package.json`）下界。
2. 运行 `pnpm install` 更新锁文件，再执行 `pnpm peers check` 与 `pnpm dedupe --check`。
3. 逐包处理目标升级区间内的宿主迁移指南、宿主公开 API 替换机会、第三方依赖外部化与 `PLATFORM_MODULES` 对齐，并执行各包专属的升级核对项（记录在对应子包的 `docs/known-risks.md`）。
4. 运行全仓 `pnpm full-check`。
5. 使用 `real-device-test` 对各包执行四重隔离真机测试（`--pkg <short-name>`）。

## Spec Kit 机制

- DSH 从 `.agents/skills/` 加载 `speckit-*`、`release` 与 `real-device-test` skill，在对话框输入 `/` 调用。
- 各 Spec Kit skill 根据当前 git 分支末段推导 `specs/<NNN>-<name>/`（末段匹配 `^[0-9]{3,}-`），模板位于 `.specify/templates/`，worktree 配置位于 `.specify/worktree-config.yml`。
- 创建 worktree 时，`.specify/scripts/create-worktree.ts` 同步远程分支并推送 `<type>/<NNN>-<name>` 占号后再创建嵌套 worktree；同号分支按完整分支名排序保留第一个，其余自动改号。
- 交付前 `.specify/scripts/check-spec-number.ts` 再次校验编号唯一性。
- `worktrees/` 已列入 `.gitignore`，Biome 与 Vitest 均跳过该目录。

## 文件地图

```text
AGENTS.md                                  # 根级会话入口与文档索引
README.md                                  # 仓库总览与各插件列表
package.json                               # 根脚本与开发工具依赖
pnpm-workspace.yaml                        # workspace 包声明、catalog 与 minimumReleaseAgeExclude
biome.json                                 # 全仓格式化与代码检查配置
tsconfig.base.json                         # 各运行环境共享的严格 TypeScript 选项
tsconfig.scripts.json                      # Node 24 原生脚本、各包 rdt 与 build/test 配置类型检查
tsconfig.test.json                         # 根级 Vitest 测试套件类型检查
vitest.config.ts                           # 根级 Vitest 配置
docs/
├── development.md                         # 本文件：本地开发、构建、CI 发布、升级与文件地图
├── testing.md                             # 测试分层、类型检查与根测试清单
├── documentation.md                       # 多层文档归属与单向引用结构
├── scripts.md                             # 脚本运行环境与全仓脚本清单
├── i18n.md                                # 插件元数据、行元数据、图标与前端字典架构
├── known-risks.md                         # 全仓公共插件与 monorepo 已知风险
└── template-conversion.md                 # 新增插件包指南与模板维护说明
packages/
├── practical-tool-bundle/                 # 实用工具合集（5 功能行、多入口与按需前端分包）
├── skill-folder/                          # 全局技能可视化分组与折叠
├── better-mcp/                            # MCP 服务器可视化管理与懒加载
├── meta-tools/                            # 工作区与会话元工具（输出 .d.ts 供下游引用）
├── lark-bridge/                           # 用飞书连接 DSH（workspace:* 依赖 meta-tools）
├── git-gui/                               # VS Code 风格 Git 图形化界面
└── template/                              # 私有参考示例与新包脚手架
scripts/                                   # 受影响包检测、非交互 changeset 生成、拓扑批量 OIDC 发布与重复发布防护
tests/                                     # 根级测试套件（文档守护、依赖版本、脚本与 RDT 基础能力）
.changeset/                                # Changesets 配置与待发布变更声明文件
specs/<NNN>-<name>/                        # 各需求的 spec、research、plan、quickstart、tasks 与 issues
.specify/
├── constitution.md                        # 变更期项目宪章
├── worktree-config.yml                    # worktree 默认基线与目录配置
├── templates/                             # Spec Kit 产物模板
└── scripts/                               # worktree 生命周期、编号校验与 PR 轮询脚本
.agents/skills/
├── real-device-test/                      # 四重隔离真机端到端测试 skill、脚本与共享参考
├── release/                               # Changesets 发版跟踪 skill 与轮询脚本
└── speckit-*/                             # Spec Kit 流程 skill 集合
.github/workflows/
├── ci.yml                                 # 多事件受影响包矩阵 full-check 与 Step Summary
└── publish.yml                            # main 分支 Changesets Release PR 与拓扑 OIDC 批量发布流程
```
