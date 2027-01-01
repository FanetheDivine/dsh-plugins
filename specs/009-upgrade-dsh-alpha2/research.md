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

### 4. 宿主公开 API 替代机会评估

- `packages/practical-tool-bundle/src/sweeper/index.ts`（保留现有批量目录扫描删除）：
  - 核对 `@deepseek-ai/dsh-workspace@0.4.1-alpha.2` 的 `deleteSession(sessionId)`：经全局单列串行队列 `this.deletionTail` 执行，每次调用均 `listStoredHeaders()` 全量扫描磁盘会话头（$O(M \times N)$ 磁盘全扫），并逐个加锁、重命名删目录与多次原子写盘，且宿主未提供批量 `deleteSessions(ids)` API。
  - 结论：保持 `session-sweeper` 现有的单次目录索引批量清理实现以保证性能，在 `packages/practical-tool-bundle/docs/known-risks.md` 记录原因；仅清理 `packages/practical-tool-bundle/src/client/sweeper.tsx` 中 `0.2.2` 之前的 `snapshot.state === 'ready'` 旧兼容分支。
- `packages/practical-tool-bundle/src/client/sidebar-file-tools/`（本次升级保持现有自建编辑器）：
  - 核对 `@deepseek-ai/dsh-client-ui-code-viewer@0.4.1-alpha.2` 与 `@deepseek-ai/dsh-client-ui-sidebar-documentpreview@0.4.1-alpha.2`：宿主通过黑盒 Component Factory `code.viewer` 提供原地编辑，不将 `@codemirror/*` 暴露到 `PLATFORM_MODULES`，也不暴露 `EditorView`、实时 `onChange(text)`、自定义 keymap 或精确选区 API。
  - 结论：本次升级保持 `sidebar-file-tools` 完整增强特性（打开即编辑、未保存草稿实时富预览、独立冲突 Diff Tab、选区字数与 `L行:C列`、`Ctrl+/` 注释切换、工作区外编辑）不变，避免扩大本次版本升级改造面。

### 5. 第三方包外部化与 `PLATFORM_MODULES` 对齐

- `@deepseek-ai/dsh-client-web@0.4.1-alpha.2/src/platform.ts` 冻结模块表为：
  `react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`、`@deepseek-ai/cordis`、`cordis`、`zod`、`@tanstack/react-virtual`、`@deepseek-ai/dsh-client-store`、`@deepseek-ai/dsh-client-ui-slots`、`@deepseek-ai/dsh-client-ui-primitives`、`@deepseek-ai/dsh-client-ui-dockkit`。
- `@deepseek-ai/dsh-client-modules@0.4.1-alpha.2/src/client/system.ts` 通过 `stripClientSuffix` 将 `/client` 后缀映射到同名根模块 id。
- 当前 6 个包 `tsdown.config.ts` 的 `PLATFORM_MODULES` 存在漂移：
  - `packages/better-mcp/tsdown.config.ts`、`packages/lark-bridge/tsdown.config.ts`、`packages/template/tsdown.config.ts` 残留已移除模块名（`@deepseek-ai/dsh-client-web-react`、`@deepseek-ai/dsh-client-ui-attachment`、`@deepseek-ai/dsh-client-schema-form`），缺失 `cordis`、`zod`、`@tanstack/react-virtual`、`@deepseek-ai/dsh-client-ui-dockkit` 等当前冻结模块。
  - `packages/practical-tool-bundle/tsdown.config.ts`、`packages/skill-folder/tsdown.config.ts`、`packages/meta-tools/tsdown.config.ts` 缺失 `cordis`。
- 宿主产物配置：6 个包均配置 `neverBundle: true`，仅 `packages/practical-tool-bundle` 按 `dependencies` 内联 `yaml`，归属正确。

## Technical Decisions

### TD-001: 封装 `settleFiber` 替代 `fiber.await()`

- **Decision**: 在 `packages/practical-tool-bundle/src/fiber-settle.ts` 新增共享辅助函数 `settleFiber(fiber)`，调用 `await fiber.settle?.()` 并在返回状态为 `FAILED`（序号 `3`）时抛出 `reason`，其余状态（含 `ACTIVE`、`PENDING`、`DISPOSED`）正常返回。
- **Rationale**: `widgets`、`experience-optimization`、`agent-optimization` 三个多功能行均需等待子插件挂载稳定，且部分子插件声明可选宿主服务依赖，在服务未挂载时合法停留在 `PENDING`。直接 `await fiber` 在 `PENDING` 时会抛出 `FiberError('PENDING')` 阻断同组其余能力，而 `fiber.settle()` 可精确区分 `PENDING` 与 `FAILED`。
- **Alternatives Considered**:
  - 在三处各自内联 `fiber.settle()` 判断：重复逻辑且不利于统一单测覆盖。
  - 使用 `await entry.fiber`：缺失可选宿主服务时会抛出 `PENDING` 错误，破坏可选能力按需挂载语义。

### TD-002: 保留 `session-sweeper` 批量目录扫描删除与 `sidebar-file-tools` 自建编辑器

- **Decision**: 保持 `packages/practical-tool-bundle/src/sweeper/index.ts` 的单次目录索引批量删除逻辑，仅清理 `src/client/sweeper.tsx` 中 `snapshot.state === 'ready'` 旧兼容判断；保持 `packages/practical-tool-bundle/src/client/sidebar-file-tools/` 现有编辑器与增强特性不变。
- **Rationale**: 已获用户明确确认。宿主 `workspaceRegistry.deleteSession` 无批量接口，逐个调用为 $O(M \times N)$ 磁盘全扫；宿主 `code.viewer` 不将 `@codemirror/*` 暴露到 `PLATFORM_MODULES` 且不暴露实时文本与选区 API，本次升级不以牺牲现有增强特性为代价重构编辑器。
- **Alternatives Considered**:
  - 逐个调用 `workspaceRegistry.deleteSession`：批量清理场景下性能显著退化。
  - 切除插件内 CodeMirror 改用 `code.viewer`：需放弃未保存草稿实时富预览、独立冲突 Diff Tab、选区字数统计与 `Ctrl+/` 注释切换，改造面超出版本升级范围。

### TD-003: 全仓 `PLATFORM_MODULES` 对齐宿主冻结模块表

- **Decision**: 全部 6 个包的 `tsdown.config.ts` 均以 `@deepseek-ai/dsh-client-web@0.4.1-alpha.2/src/platform.ts` 的 12 个冻结模块作为基准（含 `cordis`、`zod`、`@tanstack/react-virtual`、`@deepseek-ai/dsh-client-store`、`@deepseek-ai/dsh-client-ui-dockkit`），移除 3 个已不存在的旧模块名，对使用 `/client` 导入路径的包保留对应 `/client` 后缀变体。
- **Rationale**: 防止旧模块名误导或新增引用平台模块时被错误内联造成双实例错误。

