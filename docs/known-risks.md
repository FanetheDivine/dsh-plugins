# 已知风险与公共边界

本文件记录适用于全仓插件包与 monorepo 工作流的公共运行风险与宿主限制。各插件独有的风险记录在对应子包的 `docs/known-risks.md`。

## 宿主版本与预览版依赖

- 插件依赖的 `@deepseek-ai/dsh-*` 版本统一锁定在根 `pnpm-workspace.yaml` 的 `catalog:` 中，应与运行它的 DSH 宿主版本保持一致。
- 预发布版本期间宿主 API 与内部导出仍会调整；隔离真机测试脚本默认自动解析根 `catalog:` 锁定的宿主版本。
- 根 `pnpm-workspace.yaml` 启用了 `minimumReleaseAge` 供应链延迟策略，新发布的 `@deepseek-ai/*` 预发布依赖按 `<包名>@<版本>` 列入 `minimumReleaseAgeExclude`。

## 共享宿主实例与依赖归属

- 插件与宿主共享同一份 `@deepseek-ai/cordis`、`@deepseek-ai/schemastery` 及各 `@deepseek-ai/dsh-*` 运行时实例。
- 宿主已提供的依赖放在 `devDependencies`（需要声明最低宿主兼容范围时同时放入 `peerDependencies`），并在 `tsdown.config.ts` 中通过 `neverBundle` 保持 external，避免运行期出现双实例。
- 宿主未提供的第三方运行时依赖放在 `dependencies`，并在 `tsdown.config.ts` 中通过 `alwaysBundle` 内联进构建产物，避免用户环境缺少依赖。

## 前端产物与配置面板

- 浏览器端产物经 `window.__ModuleLoader__.load({ id, factory })` 闭包工厂加载，`PLATFORM_MODULES` 外的依赖随产物内联。
- 宿主调整冻结模块表或槽位名称时，需核对对应包的 `PLATFORM_MODULES` 与 `ctx.slots.register` 注册点。
- `dsh-client-schema-form` 的配置页依赖包名（`plugins.bundle.config`）或 `<包名>#<行 id>`（`plugins.row.config`）键名与 `cordis.patch.yml` 保持一致。
- Desktop 端通过应用内地址加载前端页面，页面内相对路径的 `<a>` 链接会指向应用内地址而非外部目标。

## 严格配置

- 插件 Schema 启用严格校验时，传入未声明字段或非法类型会在启动期或保存期报错拒绝。
- 配置结构调整需同步更新对应包的 Schema、前端草稿模型、默认值及说明文档。

## 国际化回退

- 宿主按当前语言沿回退链读取 `locale/*.json` 与前端字典，最终回落 `en`。
- 缺少语言文件、`exports` 声明或 `files` 声明时，宿主会回退显示英文包名或字典键名。

## Windows 长路径

- worktree 路径与深层 `node_modules` 组合在 Windows 上可能触发路径长度限制。
- 清理 worktree 时统一使用 `.specify/scripts/finish-worktree.ts`，该脚本已处理目录占用与清理重试。
