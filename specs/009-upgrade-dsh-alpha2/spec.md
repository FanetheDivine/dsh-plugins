# Feature Specification: 升级 DSH 版本到 0.4.1-alpha.2

**Feature Branch**: `chore/009-upgrade-dsh-alpha2`

**Created**: 2027-01-01

**Status**: Draft

**Affected Packages**: `root`, `packages/practical-tool-bundle`, `packages/skill-folder`, `packages/better-mcp`, `packages/meta-tools`, `packages/lark-bridge`, `packages/template`

**Input**: User description: "将dsh版本升级到alpha2"

## User Scenarios & Testing

### User Story 1 - 全仓依赖与锁文件统一升级到 DSH 0.4.1-alpha.2 (Priority: P1)

维护者在仓库内安装、构建与运行全仓检查时，全部 6 个插件包统一解析到 `@deepseek-ai/dsh-*@0.4.1-alpha.2` 与配套 `@deepseek-ai/cordis` 族版本，无多版本并存、无未满足 peer 依赖，且 `pnpm-workspace.yaml` 与 `pnpm-lock.yaml` 完全一致。

**Why this priority**: 依赖版本对齐是所有包编译、测试、打包与在 DSH `0.4.1-alpha.2` 宿主加载的前提。

**Independent Test**: 运行 `pnpm peers check`、`pnpm dedupe --check`、`pnpm check:root` 与 `pnpm full-check` 全部通过（`[Unit: Function I/O]`）。

**Acceptance Scenarios**:

1. **Given** 仓库根 `pnpm-workspace.yaml` 与 `packages/*/package.json`，**When** 运行 `pnpm install`、`pnpm peers check` 与 `pnpm dedupe --check`，**Then** 所有 `@deepseek-ai/dsh-*` 唯一解析为 `0.4.1-alpha.2`，`@deepseek-ai/cordis` 为 `4.3.1-alpha.3`，`cordis-plugin-{group,include,loader}` 为 `1.3.1-alpha.3`，`@deepseek-ai/cosmokit` 为 `1.11.1-alpha.3`，`@deepseek-ai/schemastery` 为 `3.21.1-alpha.3`，无 peer 警告或重复版本。
2. **Given** 更新后的 `pnpm-workspace.yaml`、`pnpm-lock.yaml` 与 `packages/practical-tool-bundle/package.json`，**When** 运行 `pnpm test:root`，**Then** `tests/dependency-versions.test.ts` 全部通过，`minimumReleaseAgeExclude` 覆盖全部 `@deepseek-ai/*` 锁文件条目且无旧版本残留。

---

### User Story 2 - 迁移目标版本废弃 API 与对齐宿主平台模块表 (Priority: P1)

全部插件包按 `v0.4.1-alpha.1` → `v0.4.1-alpha.2` 升级指南完成废弃 API 迁移，各包浏览器构建的 `PLATFORM_MODULES` 对齐目标版本宿主冻结模块表，确保在 DSH `0.4.1-alpha.2` 中无废弃接口调用或前端模块内联漂移。

**Why this priority**: 未迁移的废弃 API 与漂移的平台模块列表会导致后续版本直接破坏或浏览器端出现双实例错误。

**Independent Test**: 全仓 `pnpm full-check`（含类型检查、Biome、单测与 `test:dist` 产物边界校验）通过，且各包按目标版本 `0.4.1-alpha.2` 执行隔离真机测试（`[Unit: Function I/O]` + `[Real-Device: DSH]`）。

**Acceptance Scenarios**:

1. **Given** `packages/practical-tool-bundle` 的 `widgets`、`experience-optimization`、`agent-optimization` 行在可选宿主服务缺失或子插件失败时热切换，**When** 使用 `fiber.settle()` 替代已弃用的 `fiber.await()`，**Then** `PENDING` 子插件不阻断同组其余能力，`FAILED` 子插件按原错误传播。
2. **Given** `meta-tools`、`better-mcp`、`template` 的真机测试脚本在验证 volatile 配置热重载不重启插件，**When** 读取 `entry.fiber.id` 替代已弃用的 `entry.fiber.uid`，**Then** 断言仍准确验证同一 fiber 实例未重建。
3. **Given** 全仓 6 个插件包的 `tsdown.config.ts`，**When** 执行 `pnpm build` 与 `test:dist`，**Then** 全部 `PLATFORM_MODULES` 与 `@deepseek-ai/dsh-client-web@0.4.1-alpha.2` 冻结模块表对齐，无已移除模块残留且平台模块不被内联进浏览器产物。

---

### User Story 3 - 清理会话改用宿主公开永久删除 API (Priority: P2)

`packages/practical-tool-bundle` 的清理会话能力改用宿主公开 API `workspaceRegistry.deleteSession` 删除已归档会话，替代直接扫描和 `fs.rm` 磁盘日志目录的自建实现，同时清理旧版本前端兼容写法。

**Why this priority**: 符合项目宪章对宿主公开 API 替代重复实现的要求，并使清理会话兼容 SQLite 与 JSONL 持久化、自动清理宿主归档记录、无需等待重启释放内存。

**Independent Test**: 运行 `packages/practical-tool-bundle` 的 `sweeper` 单元测试覆盖正常删除、保护集合、子代理跳过、未知会话跳过与删除失败分支（`[Unit: Function I/O]`），并在 `0.4.1-alpha.2` 隔离真机上回归清理会话用例（`[Real-Device: DSH]`）。

**Acceptance Scenarios**:

1. **Given** 存在未置顶非活跃会话与已归档会话，**When** 触发清理会话，**Then** 未置顶且非打开非活跃会话先归档，再对非保护的已归档会话逐一调用 `workspaceRegistry.deleteSession` 完成永久删除并同步更新计数。
2. **Given** 已归档会话集合中包含父会话仍在的子代理、已不存在的会话或持久化不支持删除的会话，**When** 执行清理，**Then** 子代理与未知会话安全跳过不报错，不支持删除或真实删除失败的会话计入 `failed` 并记录原因。

---

### Edge Cases

- `packages/practical-tool-bundle` 子插件在单元测试中使用简化假 fiber（未实现 `settle()`）或真实 Cordis 4.3 `Fiber`（返回 `PENDING`/`ACTIVE`/`FAILED`/`DISPOSED` 快照）时，等待逻辑均正常处理且不误报。
- `workspaceRegistry.deleteSession` 删除父会话时会连带删除其 `subagent`/`side` 后代；当后续遍历到已被连带删除的子会话 id 时，收到 `WorkspaceUnknownSessionError` 须按已删除或跳过处理，不计入 `failed`。
- `workspaceRegistry.deleteSession` 不可用（旧宿主或未挂载）时，清理路由须返回明确错误而非静默吞掉或崩溃。
- `packages/practical-tool-bundle` 与 `packages/template` 中宿主行为未变的专属核对项（`dsh-tool-fs-search` 相对路径匹配、`dsh-tools` 拒绝不可枚举 `~standard` 键）不得被误删。
- 各包静态文档同步更新时必须遵守单向引用与无硬编码精确版本号规范，避免触发 `tests/package-agents-docs.test.ts` 失败。

## Requirements

### Functional Requirements

- **FR-001**: 根 `pnpm-workspace.yaml` 的 `catalog:` MUST 将全部 `@deepseek-ai/dsh-*` 锁定为 `0.4.1-alpha.2`，`@deepseek-ai/cordis` 锁定为 `~4.3.1-alpha.3`，`@deepseek-ai/cordis-plugin-{group,include,loader}` 锁定为 `~1.3.1-alpha.3`，`@deepseek-ai/schemastery` 锁定为 `~3.21.1-alpha.3`。
- **FR-002**: 根 `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` MUST 同步更新为 `pnpm-lock.yaml` 解析出的全部 `@deepseek-ai/*` 精确版本（含 `@deepseek-ai/cosmokit@1.11.1-alpha.3` 及全部传递 `@deepseek-ai/dsh-*@0.4.1-alpha.2`），并移除所有旧版本条目。
- **FR-003**: `packages/practical-tool-bundle/package.json` 的 `peerDependencies` MUST 同步更新为 `>=0.4.1-alpha.2`（全部 `@deepseek-ai/dsh-*`）、`~4.3.1-alpha.3`（`@deepseek-ai/cordis`）与 `~3.21.1-alpha.3`（`@deepseek-ai/schemastery`）。
- **FR-004**: `packages/practical-tool-bundle` 的 `src/widgets/index.ts`、`src/experience-optimization/index.ts` 与 `src/agent-optimization/index.ts` MUST 将已弃用的 `fiber.await()` 迁移为 `fiber.settle()`（在 `FAILED` 时抛出 `reason`，`PENDING` 时不阻塞同组其余能力）。
- **FR-005**: `packages/meta-tools/rdt/run-test.ts`、`packages/better-mcp/rdt/run-test.ts`、`packages/template/rdt/run-test.ts` 与 `packages/template/rdt/cases.md` MUST 将已弃用的 `fiber.uid` 迁移为 `fiber.id`。
- **FR-006**: 全部 6 个插件包的 `tsdown.config.ts` MUST 将 `PLATFORM_MODULES` 对齐至 `@deepseek-ai/dsh-client-web@0.4.1-alpha.2` 的宿主冻结模块表，移除已不存在的旧模块名（`@deepseek-ai/dsh-client-web-react`、`@deepseek-ai/dsh-client-ui-attachment`、`@deepseek-ai/dsh-client-schema-form`）并补齐当前平台模块。
- **FR-007**: `packages/practical-tool-bundle/src/sweeper/index.ts` MUST 改用宿主公开 API `workspaceRegistry.deleteSession` 删除已归档会话，移除直接扫描与 `rm` `<DSH home>/sessions` 目录的自建实现及 `@deepseek-ai/dsh-home-paths` 无用依赖（若本包无其他引用则同步清理 `package.json`）；`packages/practical-tool-bundle/src/client/sweeper.tsx` MUST 移除 `0.2.2` 之前 `snapshot.state === 'ready'` 的过时兼容判断；对应测试与文档 MUST 同步更新。
- **FR-008**: 受 `session-modes` 与 `sidebar-text-preview` 影响的测试夹具与静态文档（`packages/lark-bridge/tests/support/standard-preset.yml`、`packages/practical-tool-bundle/docs/known-risks.md` 等）MUST 同步更新为 `0.4.1-alpha.2` 当前事实。
- **FR-009**: 受影响公开包的 `CHANGELOG.md` MUST 维护待发布变更条目。

## Success Criteria

### Measurable Outcomes

- **SC-001**: `pnpm peers check` 与 `pnpm dedupe --check` 退出码均为 0，零未满足 peer 依赖，零多版本 `@deepseek-ai/*` 依赖。
- **SC-002**: 全仓 `pnpm full-check` 退出码为 0，覆盖根级脚本与测试（含 `tests/dependency-versions.test.ts` 与 `tests/package-agents-docs.test.ts`）以及全部 6 个插件包的类型检查、Biome、单测、压缩构建与 `test:dist` 产物校验。
- **SC-003**: 升级区间内全部适用迁移项（`cordis-fiber-settle`、`cordis-fiber-liveness`、`session-modes`、`sidebar-text-preview`）与各包专属核对项（`dsh-tool-fs-search`、`dsh-tools`、`dsh-client-ui-model-selection`、`PLATFORM_MODULES`）均完成核验并有测试覆盖。
- **SC-004**: 交付时明确提醒用户针对目标版本 `@deepseek-ai/dsh@0.4.1-alpha.2` 执行受影响包的四重隔离真机测试（含 `practical-tool-bundle` 的 `betterSearch` E10/E11 及清理会话回归）。

## Assumptions

- “alpha2”指 npm registry 上 `@deepseek-ai/dsh` 的 `alpha` dist-tag 对应版本 `0.4.1-alpha.2` 及其配套 `@deepseek-ai/cordis@4.3.1-alpha.3`、`@deepseek-ai/cordis-plugin-*@1.3.1-alpha.3`、`@deepseek-ai/cosmokit@1.11.1-alpha.3`、`@deepseek-ai/schemastery@3.21.1-alpha.3`。
- `packages/practical-tool-bundle` 的 `betterSearch` 与 `packages/template` 的 `ECHO_PARAMETERS` 经核对宿主 `0.4.1-alpha.2` 源码后确认宿主行为未变，继续保留。
- 本次任务不执行 `pnpm release` 发版操作，仅更新待发布 `CHANGELOG.md` 条目与代码依赖。
