# Research: 升级 DSH 版本到 0.4.1-alpha.2

## External References

| Source | Public URL | Cached Path |
| --- | --- | --- |
| DSH Upgrade Guides | https://github.com/deepseek-ai/deepseek-harness/tree/main/docs/upgrade-guide | — |
| `@deepseek-ai/dsh` npm package (`0.4.1-alpha.2`) | https://www.npmjs.com/package/@deepseek-ai/dsh/v/0.4.1-alpha.2 | — |

## Repository Findings

### 1. 目标版本矩阵与依赖管理约束

- 仓库当前在 `pnpm-workspace.yaml` 锁定 `@deepseek-ai/dsh-*` 为 `0.4.1-alpha.1`，`@deepseek-ai/cordis` 为 `~4.3.1-alpha.1`，`cordis-plugin-{group,include,loader}` 为 `~1.3.1-alpha.1`，`@deepseek-ai/schemastery` 为 `~3.21.1-alpha.1`，传递依赖 `@deepseek-ai/cosmokit` 为 `1.11.1-alpha.1`。
- npm registry 上 `@deepseek-ai/dsh` 的 `alpha` tag 为 `0.4.1-alpha.2`，其依赖矩阵为：
  - 全部 `@deepseek-ai/dsh-*`: `0.4.1-alpha.2`
  - `@deepseek-ai/cordis`: `~4.3.1-alpha.3`
  - `@deepseek-ai/cordis-plugin-loader` / `cordis-plugin-include` / `cordis-plugin-group`: `~1.3.1-alpha.3`
  - `@deepseek-ai/cosmokit`: `~1.11.1-alpha.3`
  - `@deepseek-ai/schemastery`: `~3.21.1-alpha.3`
- `packages/practical-tool-bundle/package.json` 的 `peerDependencies` 声明了 9 个 `@deepseek-ai/dsh-*`（`>=0.4.1-alpha.1`）、`@deepseek-ai/cordis`（`~4.3.1-alpha.1`）与 `@deepseek-ai/schemastery`（`~3.21.1-alpha.1`），受 `tests/dependency-versions.test.ts` 强制校验与 `catalog:` 对齐。
- `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 受 `tests/dependency-versions.test.ts` 校验，必须与 `pnpm-lock.yaml` 解析出的全部 `@deepseek-ai/*` 精确版本一一对应且无旧版本残留。

### 2. 宿主升级指南排查（`v0.4.1-alpha.1` → `v0.4.1-alpha.2` 及 `v0.4.1-alpha.2` 预发布项）

已逐篇核对 `@deepseek-ai/dsh@0.4.1-alpha.2` 随附的 `docs/upgrade-guide/v0.4.1-alpha.1/`（28 篇）与 `v0.4.1-alpha.2/`（1 篇）：

- **命中需迁移项**：
  - `v0.4.1-alpha.1/cordis-fiber-settle`：`fiber.await()` 已弃用。命中 `packages/practical-tool-bundle/src/widgets/index.ts:144`、`packages/practical-tool-bundle/src/experience-optimization/index.ts:177`、`packages/practical-tool-bundle/src/agent-optimization/index.ts:285`。其中子插件（如 `claudeSkills`、`reasoningReset`）依赖可选宿主服务，缺失时合法停留在 `PENDING`，按指南需改用 `await entry.fiber.settle()` 并在 `FAILED` 时抛出 `settled.reason`。
  - `v0.4.1-alpha.1/cordis-fiber-liveness`：`fiber.uid` 已弃用，需改用 `fiber.id`。命中 `packages/meta-tools/rdt/run-test.ts`、`packages/better-mcp/rdt/run-test.ts`、`packages/template/rdt/run-test.ts` 与 `packages/template/rdt/cases.md`。
  - `v0.4.1-alpha.1/session-modes`：移除内置 `preset-cordis`，`standard` 改名为传统模式并标记 `availability: legacy`（`order: 3`），`ptc` 成为默认模式。命中 `packages/practical-tool-bundle/docs/known-risks.md`（仍提及 `cordis` 预设）与 `packages/lark-bridge/tests/support/standard-preset.yml`（基准快照）。`.agents/skills/real-device-test/scripts/plugin-ops.ts` 与 `browser-ops.ts` 已提前支持 `legacyEnabled` 与新模式文案。
  - `v0.4.1-alpha.1/sidebar-text-preview`：移除内置 `sidebar-documentpreview/text` 渲染器，统一使用 `code`。`packages/practical-tool-bundle/src/client/sidebar-file-tools/index.tsx` 代码已只覆盖 `CODE_BODY_ID`，仅 `packages/practical-tool-bundle/docs/known-risks.md` 第 77 行仍写“覆盖宿主的 `code` 与 `text` 两个正文键”，需同步更新。
- **核对后确认兼容 / 未命中项**：
  - `v0.4.1-alpha.2/cordis-fiber-inject`：全仓无写入 `fiber.inject`。
  - `cordis-bail-result`、`cordis-class-dispatch`、`cordis-component-type`、`cordis-fiber-error`、`cordis-fiber-failure`、`cordis-fiber-signal`、`cordis-get-visibility`、`cordis-listener-disposer`、`cordis-symbol-hosts`：全仓无受影响导入或调用；`@deepseek-ai/cordis@4.3.1-alpha.3` 中 `FiberState` 枚举序号仍为 `PENDING=0, LOADING=1, ACTIVE=2, FAILED=3, DISPOSED=4, UNLOADING=5`。
  - `local-shell-providers`：`@deepseek-ai/dsh-bash-local@0.4.1-alpha.2` 重构为继承 `@deepseek-ai/dsh-shell-local` 的 `LocalShellExecutor`，但保留 `LocalBashExecutor` 导出及 `protected executeArgv(spec, argvOrPrepare, onStarted?)` 签名，且仓库未调用已移除的 `assertServiceableBashConfig`/`assertServiceablePwshConfig`。
  - `file-creation-mode`：`packages/practical-tool-bundle/src/sidebar-file-tools/file-io.ts` 已按 `{ createMode, expected }` 传入 `FsWriteOptions`。
  - `browser-binary-results`：全仓未消费 `workspaceFiles.readBytes` 或文档预览 `content.kind === 'bytes'` 的 `content.data`。
  - `agent-preset-select`、`api-session-removed-event`、`inbox-admitting-projection`、`mcp-oversized-instructions`、`auto-review-response-review`、`cua-preset-tools`、`deepseek-credential-sources`、`pi-ai-1-12-model-catalog`、`schedule-cleanup`、`web-search-default-search-api`、`workspace-installation-directory`、`workspace-session-delete-client`：全仓未命中破坏性接口变化。

### 3. 各包专属升级核对项

- `packages/practical-tool-bundle/docs/known-risks.md`（宿主 `glob` 与 `grep` 核对）：核对 `@deepseek-ai/dsh-tool-fs-search@0.4.1-alpha.2` 的 `runRipgrep`、`buildGlobCommand`、`buildGrepCommand`，ripgrep 仍以会话 `workdir` 运行且 `input.path` 位于 `--` 之后，`--glob` 仍相对 `workdir` 匹配。宿主行为保持现状，保留 `betterSearch` 能力。
- `packages/template/docs/known-risks.md`（工具声明 `z.toJSONSchema` 核对）：核对 `@deepseek-ai/dsh-tools@0.4.1-alpha.2` 的 `src/json-schema.ts`，`hasOnlyEnumerableStringKeys` 仍拒绝不可枚举的 `~standard` 键。保留 `ECHO_PARAMETERS` 与 `tests/tool-schema.test.ts` 现状。
- `packages/meta-tools/docs/known-risks.md` 与 `packages/lark-bridge/docs/known-risks.md`（官方模型选择器源码导入）：核对 `@deepseek-ai/dsh-client-ui-model-selection@0.4.1-alpha.2` 的 `src/client/catalog.ts`、`directory.ts`、`ModelSelect.tsx`、`slots.ts`、`locales.ts`，文件布局与导出接口保持兼容。

### 4. 宿主公开 API 替代机会检查

- `packages/practical-tool-bundle/src/sweeper/index.ts`：
  - 现状：归档阶段调用 `workspaceRegistry.archiveSession`，删除已归档会话阶段直接遍历 `<DSH home>/sessions/<project key>/<session id>` 并调用 `fs.rm` 删除目录，不经由宿主 API，仅适用于 JSONL 目录布局，且无法即时释放内存会话（需 `deferred` 等重启）也不清理 `archivedSessionIds`。
  - 宿主公开 API：`@deepseek-ai/dsh-workspace@0.4.1-alpha.2` 与 `@deepseek-ai/dsh-api-workspace-controller@0.4.1-alpha.2` 提供完整的公开永久删除接口 `workspaceRegistry.deleteSession(sessionId)`，自动收集 subagent/side 后代、停止释放活跃持有人、经持久化后端删除（兼容 JSONL 与 SQLite）、清理 `archivedSessionIds` 并广播 `workspace/session-deleted` 与 `api-session/removed`。
  - 同时 `packages/practical-tool-bundle/src/client/sweeper.tsx` 中 `listReady` 含 `snapshot.state === 'ready'` 旧版（`< 0.2.2`）兼容分支，可收敛为直接读取 `snapshot.phase === 'ready'`。

### 5. 第三方包外部化与 `PLATFORM_MODULES` 对齐

- `@deepseek-ai/dsh-client-web@0.4.1-alpha.2/src/platform.ts` 冻结模块表为：
  `react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`、`@deepseek-ai/cordis`、`cordis`、`zod`、`@tanstack/react-virtual`、`@deepseek-ai/dsh-client-store`、`@deepseek-ai/dsh-client-ui-slots`、`@deepseek-ai/dsh-client-ui-primitives`、`@deepseek-ai/dsh-client-ui-dockkit`。
- `@deepseek-ai/dsh-client-modules@0.4.1-alpha.2/src/client/system.ts` 通过 `stripClientSuffix` 将 `/client` 后缀映射到同名根模块 id。
- 当前 6 个包 `tsdown.config.ts` 的 `PLATFORM_MODULES` 存在漂移：
  - `packages/better-mcp/tsdown.config.ts`、`packages/lark-bridge/tsdown.config.ts`、`packages/template/tsdown.config.ts` 残留已移除模块名（`@deepseek-ai/dsh-client-web-react`、`@deepseek-ai/dsh-client-ui-attachment`、`@deepseek-ai/dsh-client-schema-form`），缺失 `cordis`、`zod`、`@tanstack/react-virtual`、`@deepseek-ai/dsh-client-ui-dockkit` 等当前冻结模块。
  - `packages/practical-tool-bundle/tsdown.config.ts`、`packages/skill-folder/tsdown.config.ts`、`packages/meta-tools/tsdown.config.ts` 缺失 `cordis`。
- 宿主产物配置：6 个包均配置 `neverBundle: true`，仅 `packages/practical-tool-bundle` 按 `dependencies` 内联 `yaml`，归属正确。
