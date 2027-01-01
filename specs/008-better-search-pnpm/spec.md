# Feature Specification: 更好的 grep & glob 显式路径搜索增强

**Feature Branch**: `fix/008-better-search-pnpm`

**Created**: 2027-01-01

**Status**: Draft

**Affected Packages**: `packages/practical-tool-bundle`

**Input**: User description: "此插件提供的grep&glob工具似乎没法搜索 pnpm下载的node_modules；需要修复 `.gitignore` 继承与按 `path` 自动放宽，且不只是 `node_modules`，而是所有相同的情况"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 显式搜索被祖先规则忽略的目录时不被外部 `.gitignore` 屏蔽 (Priority: P1)

用户或模型向 `grep` 显式传入 `path`，目标是一个位于祖先忽略规则匹配范围内的目录或其任意子目录（例如 `node_modules/vitest`、`node_modules/.pnpm`、`packages/<pkg>/node_modules/tsdown`、`dist`、`build`、`vendor/third-party`、`worktrees/<name>` 或任意被上级 `.gitignore`、`.ignore`、`.rgignore`、`.git/info/exclude` 排除的目录）。`grep` 能正常搜到目标目录内的全部内容（包括其中恰好命中外部仓库忽略规则的 `dist/`、`node_modules/` 等子目录），同时不破坏默认工作区与常规受追踪目录的忽略行为。

**Why this priority**: 即使路径本身不涉及符号链接（例如 `node_modules/.pnpm`、`dist`、`vendor`）或已精确指向单个软链包（例如 `node_modules/vitest`），祖先忽略规则仍会静默吞掉包内 `dist/` 或嵌套 `node_modules/`，造成高隐蔽性的漏检。

**Independent Test**: 在包含 `.gitignore`（排除 `ignored_dir/`、`**/dist/` 与 `node_modules/`）的临时仓库中，分别以缺省 `path`、常规受追踪目录、被忽略目录及其子目录调用 `grep`，验证祖先忽略规则仅在显式进入被忽略目录时被解除。

**Acceptance Scenarios**:

1. **Given** 仓库根 `.gitignore` 排除 `deps/` 与 `**/dist/`，且 `deps/pkg/dist/index.js` 包含目标文本，**When** 调用 `grep(path: "deps/pkg", pattern: "needle")`，**Then** 命中 `deps/pkg/dist/index.js`。[Unit: Function I/O]
2. **Given** 仓库根 `.gitignore` 排除 `node_modules/` 与 `**/dist/`，且 `node_modules/.pnpm/pkg@1/node_modules/pkg/dist/a.js` 包含目标文本，**When** 调用 `grep(path: "node_modules/.pnpm", pattern: "needle")`，**Then** 命中该文件而非仅返回 `.pnpm/lock.yaml`。[Unit: Function I/O] [Real-Device: DSH]
3. **Given** 仓库根 `.gitignore` 排除 `worktrees/`，且 `worktrees/sub` 内部拥有自己的 `.gitignore`（排除 `local_ignored/`），**When** 调用 `grep(path: "worktrees/sub", pattern: "needle")`，**Then** 命中 `worktrees/sub` 内常规文件，同时继续跳过 `worktrees/sub/local_ignored/`。[Unit: Function I/O]
4. **Given** 仓库根 `.gitignore` 排除 `**/dist/` 与 `node_modules/`，且常规受追踪目录 `packages/app` 内包含 `src/a.ts` 与 `dist/a.js`，**When** 调用 `grep(path: "packages/app", pattern: "needle")` 或缺省 `path` 调用 `grep(pattern: "needle")`，**Then** 仅命中 `src/a.ts`，继续跳过 `dist/a.js` 与 `node_modules/`。[Unit: Function I/O] [Real-Device: DSH]

---

### User Story 2 - 显式指定 `path` 时自动搜索目录内的符号链接与联接点子目录 (Priority: P1)

用户或模型向 `glob` 或 `grep` 显式传入 `path`，目标目录内部包含符号链接或 Windows 联接点子目录（包括 pnpm 的 `node_modules`、`node_modules/@scope`、`packages/<pkg>/node_modules`，以及任意非 `node_modules` 目录如 `libs/`、`skills/`、`vendor/` 等）。工具无需新增额外参数即可进入这些软链子目录并返回按 `path` 逻辑路径还原的结果，同时避免重复遍历爆炸、循环软链挂起与悬空软链误报错。

**Why this priority**: pnpm 依赖目录与众多工具链目录都以符号链接或联接点组织子目录；不能从父目录搜索它们会导致 `glob` 与 `grep` 在依赖探索、作用域包查找与跨目录链接场景下整体失效。

**Independent Test**: 在临时目录中构建普通软链集合目录（如 `libs/shared`、`libs/group/sub`）与 pnpm 风格结构（`node_modules/pkg`、`node_modules/@scope/pkg`、`.pnpm/` 含包间互链），分别调用 `glob` 与 `grep` 验证结果路径、性能与去重稳定性。

**Acceptance Scenarios**:

1. **Given** `libs/shared` 为指向外部真实目录的符号链接或联接点，且包含 `a.ts`，**When** 调用 `glob(path: "libs", pattern: "**/*.ts")` 或 `grep(path: "libs", pattern: "needle")`，**Then** 命中 `libs/shared/a.ts`（结果按逻辑路径相对会话工作目录展示）。[Unit: Function I/O] [Real-Device: DSH]
2. **Given** `node_modules` 含软链 `pkg`、作用域目录 `@scope/sub`（软链）以及真实目录 `.pnpm/`，**When** 调用 `glob(path: "node_modules", pattern: "pkg/**")`、`glob(path: "node_modules/@scope", pattern: "**/*")`、`grep(path: "node_modules", pattern: "needle")` 或 `grep(path: "node_modules/@scope", pattern: "needle")`，**Then** 均命中对应逻辑路径下的文件（含包内命中外层 `.gitignore` 的 `dist/` 目录），且不在 `.pnpm/` 内因包间互链产生多倍重复遍历。[Unit: Function I/O] [Real-Device: DSH]
3. **Given** 子包目录 `packages/app/node_modules` 仅含软链包（`pkg` 与 `@scope/sub`）及 `.bin/`，不含 `.pnpm/`，**When** 调用 `glob(path: "packages/app/node_modules", pattern: "**/*")` 与 `grep(path: "packages/app/node_modules", pattern: "needle")`，**Then** 命中全部软链包内文件。[Unit: Function I/O] [Real-Device: DSH]
4. **Given** 常规受追踪目录 `packages/app` 内既有被 `.gitignore` 忽略的 `node_modules/pkg`（软链），又有未被忽略的 `libs/shared`（软链），**When** 调用 `grep(path: "packages/app", pattern: "needle")`，**Then** 命中 `libs/shared` 内文件并继续跳过被 `.gitignore` 排除的 `node_modules/pkg`。[Unit: Function I/O]
5. **Given** 会话工作区根目录包含 `node_modules/` 与其他软链子目录，**When** 缺省 `path` 调用 `glob(pattern: "*.ts")` 或 `grep(pattern: "needle")`，**Then** 保持默认不展开工作区内的符号链接子目录，维持原有搜索范围与耗时。[Unit: Function I/O]

---

### User Story 3 - 工具描述、空结果提示与文档准确反映放宽规则 (Priority: P2)

模型阅读 `glob` 与 `grep` 的参数说明、空结果提示，或开发者查阅插件文档时，能准确了解缺省 `path` 与显式 `path` 在符号链接跟随与 `.gitignore` 继承上的行为边界，不再被过时的“内部符号链接一律不跟随”说明误导。

**Why this priority**: 工具描述直接影响模型如何构造 `path` 与 `pattern`；过时描述会诱导模型绕开 `glob`/`grep` 改用 shell 命令。

**Independent Test**: 检查注册后的工具定义与空结果渲染输出，确认文案与实际行为一致，且会话影子引用稳定性不变。

**Acceptance Scenarios**:

1. **Given** `betterSearch` 启用，**When** `glob` 或 `grep` 在显式 `path` 与缺省 `path` 下分别返回空结果，**Then** 空结果文本准确描述实际生效的搜索范围与跳过条件，不出现与新行为矛盾的限制说明。[Unit: Function I/O]
2. **Given** `betterSearch` 启用并发生外部 `tools/change` 事件，**When** 宿主工具定义未变化，**Then** 影子定义对象引用保持不变（符合宪章原则 VIII）。[Unit: Function I/O] [Real-Device: DSH]

---

### Edge Cases

- **循环符号链接**：显式 `path` 目录内存在指向自身或祖先目录的符号链接或联接点时，搜索正常完成并返回其余有效匹配，不发生死循环或无限递归。
- **悬空/损坏符号链接**：显式 `path` 目录内存在指向不存在目标的符号链接时，有匹配的结果正常返回；无匹配时返回空结果而非抛出 `SEARCH_FAILED`。
- **内部多对多符号链接网**：显式 `path` 指向类似 `.pnpm/` 的目录（内部存在大量指向同一搜索根内其他真实目录的互链）时，不产生按依赖边数放大的重复遍历。
- **跨树符号链接目标**：显式 `path` 本身是一个符号链接且指向仓库外的真实目录（或被忽略目录）时，`grep` 不受符号链接所在外层仓库的 `.gitignore` 过滤。
- **非 Git 目录的上级忽略文件**：目录不在 Git 仓库内，但祖先目录存在 `.ignore` 或 `.rgignore` 排除目标目录时，显式指定该 `path` 后 `grep` 同样不受祖先忽略文件过滤。
- **超大规模符号链接目录**：显式 `path` 下存在大量符号链接子目录时，不触发操作系统命令行参数长度上限（如 Windows 32 KiB 上限）导致进程启动失败。
- **单文件 `path`**：`grep` 的 `path` 指向单个文件（无论是否位于被忽略目录或经由符号链接可达）时，直接搜索该文件；`glob` 的 `path` 指向文件时继续报错。
- **无效或不存在的 `path`**：`path` 不存在时继续抛出包含完整路径的明确错误。
- **远程执行主机**：`exec.host !== undefined` 时继续交由宿主实现处理，不改变远程回退行为。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 当 `grep` 显式传入 `path` 且目标目录已被任意祖先忽略规则（包括 `.gitignore`、`.ignore`、`.rgignore` 与 `.git/info/exclude`）排除，或目标目录经由符号链接指向其他目录树时，系统 MUST 在搜索该目标目录时屏蔽祖先忽略文件，同时保留目标目录内部自身的忽略文件。
- **FR-002**: 当 `grep` 缺省 `path`，或显式 `path` 指向未被祖先忽略规则排除的常规目录时，系统 MUST 维持原有忽略行为，继续遵守祖先及目标目录内的全部忽略规则。
- **FR-003**: 祖先忽略规则判定 MUST 基于实际的忽略规则与文件系统结构，禁止硬编码 `node_modules` 或 `.pnpm` 等特定目录名称作为唯一触发条件。
- **FR-004**: 当 `glob` 或 `grep` 显式传入指向目录的 `path` 时，系统 MUST 能够搜索该目录内通过符号链接或联接点挂载的子目录（覆盖直接子目录与嵌套分组目录中的软链子目录，如 `libs/shared`、`node_modules/pkg`、`node_modules/@scope/pkg`），且不限定目录名称。
- **FR-005**: 通过显式 `path` 搜索符号链接/联接点子目录时，系统 MUST 按调用方看到的逻辑路径相对会话工作目录还原返回路径（位于工作区外时保留绝对路径），并保持 `pattern`、`include` 相对 `path` 匹配的既有语义（含开头 `/` 锚定语义）。
- **FR-006**: 在显式 `path` 下处理符号链接子目录时，对 `grep` MUST 遵守当前对该目录生效的忽略规则（常规目录下跳过被 `.gitignore` 排除目录中的软链；已被祖先忽略的目录下仅遵守目标目录自身内部的忽略规则）。
- **FR-007**: 在显式 `path` 下处理符号链接子目录时，系统 MUST 防护以下异常拓扑：
  - 循环符号链接不导致挂起或无限遍历。
  - 悬空符号链接不导致有效搜索失败，且在无任何匹配时不误报 `SEARCH_FAILED`。
  - 指向同一搜索根内已覆盖真实目录的内部互链（如 pnpm `.pnpm/` 中的包间依赖软链）不引发多倍重复遍历。
  - 目录下存在大量软链条目时不因命令行长度超限而启动失败。
- **FR-008**: 当 `glob` 或 `grep` 缺省 `path`（默认会话工作目录）时，系统 MUST 保持默认不展开工作区内符号链接子目录，维持原有全仓搜索范围与性能。
- **FR-009**: 系统 MUST 保持 `glob` 与 `grep` 的现有参数 Schema 不新增额外参数，同步更新工具参数描述、空结果提示文本以及 `packages/practical-tool-bundle/docs/how-it-works.md` 与 `packages/practical-tool-bundle/docs/known-risks.md`。
- **FR-010**: 变更 MUST 保持宿主 `origin` 超量溢写契约、远程执行主机回退、与 `codex-behavior` 简洁模式描述覆写的协同以及工具影子引用稳定（宪章原则 VIII）不被破坏。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 在包含 pnpm 风格软链结构（根 `node_modules`、`node_modules/@scope`、子包 `packages/<pkg>/node_modules`、`node_modules/.pnpm`）及非 `node_modules` 软链/忽略目录（`libs/`、`vendor/`、`dist/`）的验证集中，显式传入 `path` 的 `glob` 与 `grep` 命中率达到 100%，零漏检。
- **SC-002**: 常规受追踪目录与缺省 `path` 的 `grep` 搜索中，命中外部 `.gitignore` 的排除目录（如 `node_modules/`、`**/dist/`）的误入数为 0。
- **SC-003**: 在包含循环软链、悬空软链与内部互链网（如 `.pnpm`）的目录下执行显式 `path` 搜索，100% 在合理时间内正常结束，且 `.pnpm` 互链不产生多倍重复路径膨胀。
- **SC-004**: `packages/practical-tool-bundle` 的 `full-check`（类型检查、lint、单元与产物测试）以及隔离真机验证中涉及搜索工具的用例全部通过，退出码为 0。

## Assumptions

- “按 `path` 自动放宽”以显式传入 `path` 为触发条件；缺省 `path` 时维持保守默认行为，不自动在全仓范围展开符号链接或关闭 `.gitignore`。
- 当用户需要搜索整个项目内某个特定隐藏目录（如 `.pnpm`、`.github`、`.agents`）的内容时，会将 `path` 指向该目录本身；显式 `path` 下 `grep` 仍跳过未被显式指定的内部隐藏子目录（例如 `grep(path: "node_modules")` 跟随 `node_modules/vitest` 等可见软链包，不额外扫描隐藏的 `.pnpm/` 造成重复）。
- 工具参数 Schema 保持现有字段（`glob`: `pattern`, `path`；`grep`: `pattern`, `path`, `include`），不增加额外开关参数。
- 宿主 `@deepseek-ai/dsh-tool-fs-search` 仍作为底层 ripgrep 执行与结果解析提供方；本特性在其之上补充搜索前的路径/忽略判定与参数构建适配。
