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
