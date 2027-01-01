# Changesets

本目录由 Changesets（`@changesets/cli`）管理，用于记录各公开插件包的待发布版本升级与变更说明。

- 非交互添加变更：`pnpm changeset:add -- --pkg <短名|包名>:<patch|minor|major> --summary "<说明>"`
- 交互式添加变更：`pnpm changeset`
- 查看待发布状态：`pnpm changeset status`

私有包 `dsh-plugin-template` 已在 `config.json` 的 `ignore` 中排除。
