# 新增插件包指南

`packages/template` 是本 monorepo 内的私有参考模板包（`private: true`，不发布到 npm），提供最小可运行的宿主工具、前端槽位、配置页表单、单测与隔离真机测试结构。

## 从模板新增插件包

1. 复制 `packages/template` 为 `packages/<short-name>`。
2. 更新 `packages/<short-name>/package.json`：
   - 设置 `name` 为 `dsh-plugin-<short-name>`、`version` 为 `0.1.0`，移除 `private: true`。
   - 更新 `description`、`keywords`、`repository.directory`、`homepage`、`bugs` 与 `scripts.release`。
   - 全部 `@deepseek-ai/*` 与共享开发依赖保持 `catalog:`；依赖仓内其他插件包时使用 `workspace:*`。
   - 需要随包提供图标时在 `exports` 与 `files` 中补充 `./icon` 与 `icon.svg`。
3. 同步更新以下包内文件：
   - `AGENTS.md`（包定位、专属契约与包内文档索引）
   - `README.md`（补上公开包的 shields.io npm 徽标、插件简介与功能列表）
   - `cordis.patch.yml`、`tsdown.config.ts` 的 `CLIENT_ID`、`src/client/locales.ts`、`locale/*.json`、`rdt/env-config.ts` 与 `rdt/cases.md`
4. 判断类型产物策略：
   - 仅作为终端插件使用时，保持无 `.d.ts` 与 `tsdown --minify` 构建配置。
   - 需要向其他插件包暴露 TypeScript 类型声明时，参考 `packages/meta-tools` 启用 `build:types`。
5. 在仓库根目录的 `AGENTS.md` 与 `README.md` 插件列表中登记新包。
6. 运行 `pnpm install`、`pnpm --filter dsh-plugin-<short-name> full-check` 与 `pnpm check:root` 验证通过。
7. 首次发版前按 [development.md](./development.md#首次配置-npm-trusted-publishing) 为新包绑定 npm Trusted Publisher。

## 维护模板包本身

修改 `packages/template` 本身时，保持 `demo_echo` 示例工具、示例行槽位、配置页表单、`README.md`、全部单测与隔离真机用例完整可用，以便直接作为新插件脚手架复制。
