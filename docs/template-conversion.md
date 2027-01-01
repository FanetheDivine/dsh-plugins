# 新增插件包指南

`packages/template` 是本 monorepo 内的参考模板包（`private: true`，不发布到 npm）。新增插件包时按以下步骤创建：

1. 复制 `packages/template` 为 `packages/<short-name>`。
2. 修改 `packages/<short-name>/package.json`：
   - 设置 `name` 为 `dsh-plugin-<short-name>`、`version` 为 `0.1.0` 并删除 `private: true`。
   - 更新 `description`、`keywords`、`repository.directory`、`homepage` 与 `scripts.release`。
   - 全部 `@deepseek-ai/*` 与共享开发依赖保持 `catalog:`；若依赖仓内其他插件包，使用 `workspace:*`。
3. 同步更新 `AGENTS.md`、`cordis.patch.yml`、`tsdown.config.ts` 的 `CLIENT_ID`、`src/client/locales.ts`、`locale/*.json`、`README.md` 与 `rdt/env-config.ts`。
4. 若新包不需要被其他插件包导入类型，保持无 `.d.ts` 与 `tsdown --minify` 构建配置；若需对外暴露类型声明，参考 `packages/meta-tools` 启用 `build:types`。
5. 在根 `AGENTS.md` 与 `README.md` 的插件表中登记新包。
6. 运行 `pnpm install && pnpm --filter dsh-plugin-<short-name> full-check` 验证通过。
7. 首次发版前在 npmjs.com 将该包的 Trusted Publisher 绑定到 `FanetheDivine/dsh-plugins` 与 `.github/workflows/publish.yml`。
