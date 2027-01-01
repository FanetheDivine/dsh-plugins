# 开发

## 本地加载

1. 运行 `pnpm dev`，tsdown 监听 `src/` 并重建 `dist/index.mjs` 与 `dist/client.js`。
2. 在 profile 的 `cordis.patch.yml` 中加入：

```yaml
- insert:
    - id: dsh-plugin-template-dev
      name: file:///<repo>/dist/index.mjs
```

前端部分不需要额外的插件行。宿主读到包的 `dsh.client` 声明后加载 `dist/client.js`。改动前端代码后重建并刷新页面。

## 热更新

在同一文件启用 `hmr` 并监听 `dist`：

```yaml
- id: hmr
  disabled: false
  config:
    root: ["<repo>/dist"]
    ignored: ["**/node_modules"]
```

- 修改补丁后无需重启 DSH，运行中的 profile 会重新应用补丁。
- 插件行指向新路径时同时修改 `id`，确保宿主加载新路径的模块。
- 仓库路径含 `.agents` 等点目录时，去掉默认的 `**/.*` 忽略规则。

## 前端构建

`tsdown.config.ts` 有两组构建：

| 构建组 | 入口 | 产物 |
| --- | --- | --- |
| 宿主 | `src/index.ts` | `dist/index.mjs` |
| 浏览器 | `src/client/index.ts` | `dist/client.js` |

- 浏览器组用 banner/footer/intro 包成 `window.__ModuleLoader__.load({ id, factory })` 闭包工厂。
- `PLATFORM_MODULES` 列出宿主冻结模块表提供的模块，构建时保持 external。
- 新增或升级宿主客户端依赖时，按[宪章](../.specify/constitution.md)原则 I 核对平台种子表与宿主版本。
- 类型声明由 `pnpm build:types` 按 `tsconfig.host.json` 与 `tsconfig.client.json` 分别生成到 `dist/` 与 `dist/client/`。
- 前端 UI 风格与组件复用约束见[宪章](../.specify/constitution.md)原则 VI。

## 前端 UI 链接

前端 UI 里 `a` 标签的 `href` MUST 使用完整 URL：

- 完整 URL 含协议与主机，例如 `https://github.com/<owner>/<repo>`。
- Desktop 用应用内地址加载前端页面。`href` 写成相对路径时，点击后指向应用地址，打不开目标。

## 环境要求

- Node.js 24.9 及以上，与 DSH 的运行要求一致；CI 使用 Node 24。
- pnpm 11。

## 命令

| 命令 | 作用 |
| --- | --- |
| `pnpm check:root` | 校验根级脚本、公共测试与全仓 Biome lint |
| `pnpm check` | 运行根级检查与全仓各包 `check` |
| `pnpm build` | 全仓各包打包与 `test:dist` |
| `pnpm full-check` | 运行 `check:root` 与全仓各包 `full-check` |
| `pnpm --filter <pkg> dev` | 单包监听构建（未压缩） |
| `pnpm --filter <pkg> check` | 单包类型检查、lint 与 `test:code` |
| `pnpm --filter <pkg> full-check` | 单包完整校验（含压缩构建与 `test:dist`） |
| `pnpm affected -- --base origin/main` | 计算当前分支相对基线受影响的包列表 |
| `pnpm lint` / `pnpm lint:fix` / `pnpm format` | 全仓 Biome 检查、修复与格式化 |
| `pnpm release -- <pkg> [patch\|minor\|major]` | 单包完整校验、升版、归档 CHANGELOG、打 `<pkg-name>@<version>` tag 并推送 |

打包约定：除 `dsh-plugin-meta-tools` 保留 `.d.ts`（`pnpm build:types`）供其他包引用外，其余插件包 `build` 统一启用 `tsdown --minify` 且不在 `dist/` 中输出 `.d.ts` / `.d.ts.map`。

## CI 与发布

- `.github/workflows/ci.yml`：PR 触发，`detect` job 运行 `scripts/affected.ts` 计算受影响范围（含上游依赖反向传导，例如修改 `meta-tools` 自动联动校验 `lark-bridge`；修改根配置或锁文件时全量校验），仅对受影响包并行执行 `full-check`，并汇总到 `CI` 状态 job。
- `.github/workflows/publish.yml`：推送 `dsh-plugin-*@*` tag 触发。校验 tag 与目标包 `package.json` 一致后执行 `full-check`，通过 `pnpm pack` 生成已重写 `workspace:*` 与 `catalog:` 的 tarball，再用 Node 24 自带的 `npm publish <tarball>` 通过 OIDC Trusted Publishing 发布。

## 测试

测试分层、自封闭约束与真机验证规范见 [testing.md](./testing.md)。文案与元数据规范见 [i18n.md](./i18n.md)。

## 依赖升级

`@deepseek-ai/dsh-*` 的版本规则见[宪章](../.specify/constitution.md)原则 I。

升级步骤：

1. 在根 `pnpm-workspace.yaml` 的 `catalog:` 中统一修改 `@deepseek-ai/*` 版本，并同步更新 `minimumReleaseAgeExclude` 与 `packages/practical-tool-bundle/package.json` 的 `peerDependencies` 下界。
2. 运行 `pnpm install` 更新锁文件并执行 `pnpm peers check`。
3. 按[宪章](../.specify/constitution.md)原则 I 迁移已废弃 API、替换可复用宿主公开 API 的重复实现，并审查第三方包外部化与内联配置。
4. 运行全仓 `pnpm full-check`。
5. 按 [real-device-test](../.agents/skills/real-device-test/SKILL.md) 对各包执行隔离真机测试（`--pkg <short-name>`）。

### 宿主 glob 与 grep 的替换

宿主 `glob` 与 `grep` 的 `pattern` 与 `include` 相对会话工作目录匹配，`path` 只限定搜索范围。`packages/practical-tool-bundle` Agent 优化行的 `betterSearch` 能力重新实现这两个工具，使二者相对 `path` 匹配。

每次更新 `@deepseek-ai/dsh` 版本 MUST 检查新版本 `@deepseek-ai/dsh-tool-fs-search` 的实现：

1. 阅读 `runRipgrep`、`buildGlobCommand` 与 `buildGrepCommand`，确认 ripgrep 的工作目录与 `path` 的传递方式。
2. 运行 `practical-tool-bundle` 的真机用例 E11。该用例关闭 Agent 优化中的「更好的 grep & glob」开关，并断言宿主 `glob` 的当前行为。
3. 按结论处理：
   - 宿主已相对 `path` 匹配：移除「更好的 grep & glob」能力、Agent 优化配置项 `betterSearch`、对应源码、测试、文档与真机用例，并删除本节。
   - 宿主行为保持现状：核对该能力依赖的宿主导出，并通过真机用例 E10。

## Spec Kit 流程

DSH 从 `.agents/skills/` 加载 `speckit-*` skill，在对话框输入 `/` 调用。

- 执行条件见 [AGENTS.md](../AGENTS.md#开发流程) 的开发流程节。
- 分支与 worktree 规则见 [speckit-worktree-create](../.agents/skills/speckit-worktree-create/SKILL.md)。

| 步骤 | 命令 | 产出 |
| --- | --- | --- |
| 1 | `/speckit-worktree-create <需求描述>` | 主工作区 `main` 同步到 `origin/main`，占号分支与 worktree |
| 2 | `/speckit-specify <需求描述>` | 探索现状写入 `research.md`，缓存外部文档/UI 到 `references/`，生成 `spec.md` 并按 `speckit-clarify` 规则澄清需求，完成后汇总汇报调研与规格摘要并等待用户确认规格 |
| 3 | `/speckit-plan` | 补充技术调研到 `research.md`，按 `speckit-clarify` 规则澄清技术取舍，生成 `plan.md` 及 `data-model.md`、`contracts/`、`quickstart.md` 等设计产物 |
| 4 | `/speckit-tasks` | 按用户故事拆分的 `tasks.md`，含 `data-model.md` 受约束字段引用校验 |
| 5 | `/speckit-analyze` | 跨产物一致性报告，含 `data-model.md` 字段约束覆盖与冲突检查 |
| 6 | `/speckit-implement` | 按 `tasks.md` 阶段完成的实现与验收前汇总，完成后等待用户验收 |
| — | `/speckit-clarify` | 供 `speckit-specify` 与 `speckit-plan` 引用的通用提问规则 |
| — | `/speckit-intake <报告>` | `issues.md` 中的轻量记录，并按类型分流到 `/speckit-converge` 或 `/speckit-specify` |
| 7 | `/speckit-worktree-finish` | 交付模式完成基线同步、编号校验、PR 交付与清理；`abandon` 模式放弃并清理分支与 worktree |

- `base_ref` 默认为 `origin/main`，必须已包含 `.specify/scripts/` 与 `.agents/skills/`。
- 创建 worktree 时，`.specify/scripts/create-worktree.ts` 先同步远程全部分支，再推送 `<type>/<NNN>-<name>` 占号，最后创建 worktree。
- 同号分支按完整分支名排序，保留第一个，其余自动改号；占号失败时中止，不留下分支与 worktree。
- `/speckit-worktree-finish` 在推送与 PR 前运行 `.specify/scripts/check-spec-number.ts`，发现同号时停止。
- `worktrees/` 已加入 `.gitignore`，biome 与 vitest 也会跳过它。
- 记录与分流规则见 [speckit-intake](../.agents/skills/speckit-intake/SKILL.md)，触发条件见 [AGENTS.md](../AGENTS.md#关于-issue-的说明)。

## 维护 Spec Kit 流程

`.agents/skills/speckit-*` 与 `.specify/templates/` 由本仓库直接维护。各流程统一按当前 git 分支末段推导 `specs/<NNN>-<name>/`，末段须匹配 `^[0-9]{3,}-`，并直接读取 `.specify/templates/` 与 `.specify/constitution.md`。

- [speckit-clarify](../.agents/skills/speckit-clarify/SKILL.md) 定义通用提问规则，由 [speckit-specify](../.agents/skills/speckit-specify/SKILL.md) 与 [speckit-plan](../.agents/skills/speckit-plan/SKILL.md) 引用。
- `research.md` 遵循 [research-template.md](../.specify/templates/research-template.md)，在 `speckit-specify` 阶段初始化并在 `speckit-plan` 阶段复用补充；`references/` 与外部来源索引遵循[宪章](../.specify/constitution.md)原则 V。
- [speckit-intake](../.agents/skills/speckit-intake/SKILL.md) 独立维护 `issues.md` 与分流规则。
- [speckit-worktree-create](../.agents/skills/speckit-worktree-create/SKILL.md) 与 [speckit-worktree-finish](../.agents/skills/speckit-worktree-finish/SKILL.md) 管理分支占号、worktree 生命周期与 PR 交付。

## 脚本

全部脚本的 TypeScript 实现规范、输出克制规则与完整脚本清单见 [scripts.md](./scripts.md)。

## 文件地图

```text
cordis.patch.yml            # 插件行，dsh plugin add 时插入 profile
tsconfig.json               # Solution-style 根配置，通过 references 索引各运行环境配置
tsconfig.base.json          # 各环境共享的严格类型检查选项
tsconfig.host.json          # 宿主插件源码（src/ 排除 src/client/）配置与声明输出
tsconfig.client.json        # 浏览器前端源码（src/client/）配置与声明输出
tsconfig.scripts.json       # Node 24 原生脚本与根配置（erasableSyntaxOnly + nodenext）
tsconfig.test.json          # Vitest 测试套件（tests/）类型检查配置
src/
├── index.ts                # 打包入口，导出 name、inject、apply、Config
├── config.ts               # Config schema、默认值、严格校验与热重载读取
├── constants.ts            # 共享常量
├── demo-tool.ts            # demo_echo 工具
├── events.ts               # agent 事件监听示例
├── types.ts                # 宿主类型再导出
├── utils.ts                # 零依赖工具函数
└── client/
    ├── index.ts            # 浏览器入口：注册字典、示例行与配置页
    ├── config-form.ts      # 配置页草稿模型与行键常量
    ├── config-page.tsx     # 配置页的 summary 与 page 视图
    ├── demo-dock.tsx       # 前端示例行组件
    └── locales.ts          # 中英文字典与命名空间
dist/
├── index.mjs               # 宿主产物
├── client.js               # 浏览器闭包工厂产物
├── index.d.ts              # 宿主类型声明
└── client/                 # 前端类型声明
scripts/release-archive.ts  # 发布时归档 CHANGELOG
locale/                     # 插件元数据资源，规范见 i18n.md
tests/                      # vitest 测试套件
changelogs/                 # 各版本的 CHANGELOG 归档
docs/                       # 开发者文档
specs/<NNN>-<name>/         # 每个需求的 spec、plan、tasks 与 issues.md
.agents/skills/
├── real-device-test/       # 四重隔离真机端到端测试 skill 与脚本
├── release/                # 发版 skill
└── speckit-*/              # Spec Kit 流程 skill
.specify/
├── constitution.md         # 项目宪章
├── worktree-config.yml     # worktree 配置
├── templates/              # Spec Kit 产物模板
└── scripts/                # worktree 与 CI 轮询脚本
.github/workflows/ci.yml    # CI：Node 24 check 与默认禁用的 publish
```
