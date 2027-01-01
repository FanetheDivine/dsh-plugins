# Quickstart: `dsh-plugin-git-gui` Package & Initial npm Publish

## 1. Install and Full-Check

```sh
pnpm install
pnpm --filter dsh-plugin-git-gui full-check
pnpm full-check
```

Expected: 全部命令退出码为 `0`，`packages/git-gui/dist/` 包含压缩后的 `index.mjs` 与 `client.js` 且不含 `.d.ts`。

## 2. Isolated Real-Device Test

按 `real-device-test` 流程对 `--pkg git-gui` 执行四重隔离真机验证：

- 后端用例 A1 通过（插件已激活，版本与 `dist/index.mjs` 哈希一致）。
- 浏览器用例 C1、C2 通过（插件页展示已安装且启用，控制台与页面零报错）。
- 清理本次隔离临时目录。

## 3. Pack, Publish `0.1.0`, and Bind Trusted Publisher

```sh
# 在 packages/git-gui 目录用 pnpm pack 解析 catalog: 生成 tarball
pnpm --filter dsh-plugin-git-gui pack --pack-destination <tmp-dir>

# 核验 tarball manifest 无 catalog:/workspace:* 残留后发布
npm publish <tmp-dir>/dsh-plugin-git-gui-0.1.0.tgz --access public

# 绑定 GitHub Actions Trusted Publisher
npm trust github dsh-plugin-git-gui \
  --repo FanetheDivine/dsh-plugins \
  --file publish.yml \
  --allow-publish \
  -y

# 核验 npm 包记录与 Trusted Publisher
npm view dsh-plugin-git-gui version
npm trust list dsh-plugin-git-gui
```

Expected:

- `npm view dsh-plugin-git-gui version` 输出 `0.1.0`。
- `npm trust list dsh-plugin-git-gui` 显示已绑定 `FanetheDivine/dsh-plugins` 的 `publish.yml`。
- 清理 `<tmp-dir>` 临时 tarball。
