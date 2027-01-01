# Research: 更好的 grep & glob 显式路径搜索增强

## Repository Findings

- `packages/practical-tool-bundle/src/better-search/tools.ts` 重新实现了宿主 `glob` 与 `grep` 工具：将 `path` 解析为 `target.root` 作为 ripgrep 工作目录，调用宿主 `@deepseek-ai/dsh-tool-fs-search` 导出的 `buildGlobCommand`、`buildGrepCommand` 与 `runRipgrep`，再将输出路径通过 `toWorkdirRelative` 还原为相对会话工作目录的形式。
- `packages/practical-tool-bundle/src/better-search/index.ts` 在每个会话作用域注册 `glob` 与 `grep` 影子定义，通过 `src/tool-change-coordinator.ts` 与 `src/tool-shadow-reuse.ts` 保证事件合批、自写入屏蔽与引用稳定（满足宪章原则 VIII）。
- 宿主 `@deepseek-ai/dsh-tool-fs-search` 的命令构建行为：
  - `buildGlobCommand` 生成 `--files [--glob=!** --glob={...}/] --glob=<pattern> --sort=modified --no-ignore --hidden --glob=!**/.git ...`，未传入 `--follow`。
  - `buildGrepCommand` 生成 `--json --regexp=<pattern> [--glob=<include>] -- <path>`，未传入 `--follow`、`--no-ignore`、`--no-ignore-parent` 或 `--hidden`。
- 当前实现存在两类通用缺陷（不只限于 `node_modules`，覆盖所有相同结构）：
  1. **祖先忽略规则继承（影响 `grep`）**：当显式 `path` 指向被祖先 `.gitignore`、`.ignore`、`.rgignore` 或 `.git/info/exclude` 排除的目录或其子目录（如 `node_modules`、`node_modules/vitest`、`node_modules/.pnpm`、`dist`、`vendor/lib`、`worktrees/<name>`）时，ripgrep 仍向上读取祖先忽略文件，导致目标目录内命中祖先规则（如 `node_modules/`、`**/dist/`）的子目录与文件被静默跳过。实测仓库根 `.gitignore` 含 `node_modules/` 与 `**/dist/` 时，`grep(path: "node_modules/.pnpm")` 仅命中 `lock.yaml`，`grep(path: "packages/practical-tool-bundle/node_modules/tsdown")` 漏掉整个 `dist/` 目录，`grep(path: "node_modules/vitest")` 漏掉 `dist/` 中全部匹配。
  2. **符号链接/联接点子目录跳过（同时影响 `glob` 与 `grep`）**：当显式 `path` 指向包含符号链接/联接点子目录的目录（如 pnpm 根 `node_modules`、作用域目录 `node_modules/@scope`、工作区子包 `packages/<pkg>/node_modules`，或任意自定义软链目录如 `libs/`、`skills/`、`vendor/`）时，ripgrep 默认不进入符号链接子目录，导致全部软链条目被跳过。
- 实测 ripgrep 行为约束：
  - 对被祖先忽略的目标目录传入 `--no-ignore-parent` 时，ripgrep 屏蔽祖先 `.gitignore`、`.ignore`、`.rgignore` 与 `.git/info/exclude`，同时仍遵守目标目录自身内部的 `.gitignore`/`.ignore`（例如嵌套独立仓库或 worktree 自身的 `.gitignore` 仍生效）。
  - 在包含内部互链网（如 pnpm `node_modules/.pnpm` 内各包互指依赖）的目录上直接全局开启 `--follow` 会触发约 10 倍重复遍历（实测根 `node_modules` 从 10,855 文件膨胀到 97,282 文件，其中 `.pnpm/` 占 96,372；`.pnpm` 内 `grep` 从 285ms / 94 行膨胀到 3,007ms / 861 行），而对显式位置参数传入软链目录时 ripgrep 会进入该软链目录但不再递归跟随其内部互链（实测根 `node_modules` `glob` 仅 11,711 文件 / 62ms，`grep` 49ms）。
  - 开启 `--follow` 时遇到悬空符号链接或循环符号链接，ripgrep 会向 stderr 写入错误并以退出码 2 结束；当搜索结果为空时，当前 `partialDiagnostics` 会把退出码 2 且 `found === 0` 视为致命错误 `SEARCH_FAILED`。
- 相关文档与测试：
  - `packages/practical-tool-bundle/tests/better-search.test.ts`：当前 `better-search` 单元测试。
  - `packages/practical-tool-bundle/docs/how-it-works.md` 与 `packages/practical-tool-bundle/docs/known-risks.md`：记录 `better-search` 的行为与限制。
  - `packages/practical-tool-bundle/rdt/browser-test.ts`（用例 E10、E11、E12）与 `packages/practical-tool-bundle/rdt/cases.md`：真机端到端搜索回归用例。
- 宪章约束：
  - 原则 II（`docs/testing.md`）：行为变更须配函数边界单测并满足自封闭约束；涉及宿主搜索工具真实运行链路的变更需同步维护隔离真机验证。
  - 原则 IV：交付前须通过 `packages/practical-tool-bundle` 的 `full-check`。
  - 原则 VIII：保持工具影子注册的事件合批、自写入屏蔽、引用稳定与完整源快照不变。

## Technical Decisions

### Decision 1: 祖先忽略规则解除方式与判定机制

- **Decision**: 新增 `packages/practical-tool-bundle/src/better-search/ignore.ts`，复用 `src/sidebar-file-tools/dir-search.ts` 已有的 `parseGitignoreFile` 与 `matchGitignoreRules` 实现纯 Node 祖先忽略判定（支持 `.gitignore`、`.ignore`、`.rgignore` 与 `.git/info/exclude`，含 git worktree 的 `.git` 文件解析），并在显式 `path` 命中祖先忽略规则或跨仓库软链边界时为 `grep` 注入 `--no-ignore-parent`。
- **Rationale**:
  - 实测 ripgrep 的 `--no-ignore-parent` 同时屏蔽祖先 `.gitignore`、`.ignore`、`.rgignore` 与 `.git/info/exclude`，且保留目标目录自身内部的忽略文件（例如嵌套 worktree 的 `.gitignore` 仍生效）。
  - 纯 Node 沿父链逐段判定耗时 < 1ms，不额外启动 `git` 子进程，不依赖宿主机是否安装 `git` 或 `~/.gitconfig`，同时覆盖非 Git 目录的 `.ignore`/`.rgignore`，完全符合测试自封闭约束。
  - 不硬编码 `node_modules` 或 `.pnpm`，统一覆盖所有被祖先规则忽略的目录与跨树软链目录。
- **Alternatives considered**:
  - **对所有显式 `path` 无条件传 `--no-ignore-parent`**：拒绝；搜索 `packages/practical-tool-bundle` 等常规受追踪目录时会导致其内部 `node_modules/` 与 `dist/` 误入结果。
  - **调用 `git check-ignore` 子进程**：拒绝；增加每次 `grep` 的子进程开销、依赖本机 `git` 环境与 `~/.gitconfig`，且无法识别非 Git 目录的 `.ignore`/`.rgignore`。
  - **传 `--no-ignore` 替代 `--no-ignore-parent`**：拒绝；会一并关闭目标目录自身的 `.gitignore`（破坏嵌套仓库或 worktree 的本地忽略规则）。

### Decision 2: 显式 `path` 下符号链接/联接点子目录的发现与执行机制

- **Decision**: 新增 `packages/practical-tool-bundle/src/better-search/symlinks.ts`，当 `glob` 或 `grep` 显式传入指向目录的 `path` 时，执行有界两级优先 BFS（先扫非隐藏目录，再按剩余预算扫隐藏目录，固定扫描目录上限与深度上限，跳过 `.git` 等 VCS 元数据目录），收集有效的符号链接/联接点子目录，不向 ripgrep 传 `--follow`，而是将有效软链子目录作为显式位置参数与 `.` 一起传给 `runRipgrep`（超过约 16 KiB argv 预算时分批执行并合并结果）。
- **Rationale**:
  - ripgrep 对作为显式位置参数传入的软链目录会直接进入搜索，同时不递归跟随其内部互链；实测在根 `node_modules` 上 `glob` 仅 11,711 文件 / 62ms（全局 `--follow` 为 97,282 文件 / 432ms），`grep` 仅 49ms。
  - 在传给 ripgrep 之前已通过 `stat` + `realpath` 剔除悬空软链与循环软链，避免 ripgrep 触发 `os error 2` / `File system loop found` 导致退出码 2 并在无匹配时误抛 `SEARCH_FAILED`。
  - 内部互链去重规则不硬编码 `.pnpm`：对目标真实路径位于 `realRoot` 内部的软链，仅当软链本身为非隐藏路径而其真实目标位于隐藏子树下（例如可见入口指向隐藏存储池），或用户的 `pattern`/`include` 静态前缀显式命中该软链路径时才展开；其余已被 `.` 在同可见度下覆盖的内部互链直接跳过。
  - 对 `grep`，BFS 同步遵守当前对 `target.root` 生效的忽略规则与隐藏目录过滤，确保常规目录下被 `.gitignore` 排除目录中的软链不被带入。
  - 只将软链目录（不将软链文件）作为位置参数传入，避免 ripgrep 对显式文件参数跳过 `--glob` 过滤。
  - 按字节预算分批构造位置参数，避免超大依赖目录触发 Windows 32 KiB 命令行上限。
- **Alternatives considered**:
  - **直接向 ripgrep 传入 `--follow`**：拒绝；实测在 `.pnpm` 互链网上导致 ~10 倍重复遍历膨胀（`grep` 耗时 285ms → 3,007ms），且悬空/循环软链导致无匹配时退出码 2 误报错。
  - **仅在首次搜索返回 0 条结果时回退 `--follow`**：拒绝；目录同时含真实文件/目录（如 `packages/<pkg>/node_modules/.bin`、`libs/index.ts`）与软链时首次非空，无法触发回退，导致漏检。
  - **用纯 Node 递归替代 ripgrep**：拒绝；牺牲 ripgrep 的正则与大规模文本检索性能，并偏离宿主 `@deepseek-ai/dsh-tool-fs-search` 契约。

### Decision 3: 与宿主 `buildGlobCommand` / `buildGrepCommand` 的参数适配方式

- **Decision**: 继续调用宿主 `buildGlobCommand` 与 `buildGrepCommand` 生成基础 argv，通过纯函数辅助器在其上做最小无损改写：
  - `grep` 需屏蔽祖先忽略时，在 `--` 之前插入 `--no-ignore-parent`。
  - 存在发现的软链子目录时：对 `glob` 在 argv 末尾追加 `--`、`.` 与本批软链相对路径（后续批次仅传本批软链）；对 `grep` 在既有 `-- .` 后追加本批软链相对路径（后续批次将 `.` 替换为本批软链）。
  - 既无 `noIgnoreParent` 又无软链子目录时，透传宿主原始 argv 保持零变化。
- **Rationale**: 保留宿主命令构建（含 `glob` 目录剪枝、`--sort=modified`、`--hidden`、VCS 排除与 `grep` 的 `--json`、`--regexp=`、`--glob=`）与全部现有单测兼容性，同时实测 `buildGlobCommand` 的目录剪枝在追加 `-- . <symlink>` 后仍准确命中软链目录并剪除无关分支。
- **Alternatives considered**:
  - **绕过宿主 `buildGlobCommand`/`buildGrepCommand` 自拼全部 ripgrep 参数**：拒绝；与宿主升级契约脱钩，增加维护与漂移风险。

