# Quickstart: 更好的 grep & glob 显式路径搜索增强

## 前置条件

- Node.js >= 24.9、pnpm 11。
- 位于特性 worktree：`worktrees/008-better-search-pnpm`。

## 1. 单元测试与全包门禁

运行 `practical-tool-bundle` 完整校验（类型检查、Biome lint、单元测试、压缩构建与打包新鲜度校验）：

```sh
pnpm --filter dsh-plugin-practical-tool-bundle full-check
```

预期结果：退出码为 0，全部单测（含 `tests/better-search.test.ts` 的祖先忽略规则、软链发现、循环/悬空/互链防护与分批执行用例）与 `test:dist` 通过。

## 2. 隔离真机验证

按 `.agents/skills/real-device-test/SKILL.md` 启动隔离真机测试（独立 `@deepseek-ai/dsh` 缓存、独立 `DSH_HOME` 与独立工作区）：

```sh
node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json
```

执行 `packages/practical-tool-bundle/rdt/browser-test.ts` 完整用例（重点核对 E1、E9、E10、E11、E12）：

- **E10**：验证真实宿主 ripgrep 下：
  - `glob` / `grep` 显式搜索 `node_modules`、`node_modules/@scope`、`node_modules/pkg`、`node_modules/.pnpm`；
  - `glob` / `grep` 显式搜索非 `node_modules` 软链目录（`libs/`）与被忽略目录（`vendor/third-party` 含 `dist/`）；
  - 常规目录与缺省 `path` 的 `grep` 继续遵守 `.gitignore` 跳过被忽略目录。
- **E11**：关闭「更好的 grep & glob」开关恢复宿主行为，重新开启后恢复增强搜索。
- **E1 / E9**：验证工具影子引用稳定与零事件回环。
- **E12**：验证展示会话与浏览器控制台零报错。
