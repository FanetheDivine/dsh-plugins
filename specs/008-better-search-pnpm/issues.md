# Issues: 更好的 grep & glob 显式路径搜索增强

| ID | Date | Summary | Classification | Route | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| I-001 | 2027-01-01 | 真机展示用例 E12（及 E10 样例）需补充 `grep` 与 `glob` 成功搜索符号链接目录以及被 `.gitignore` 忽略目录的完整示例 | Implementation Gap | `/speckit-converge` | Routed | `packages/practical-tool-bundle/rdt/browser-test.ts` 的 E12 仅保留旧 4 项调用，未在侧栏保留的展示会话中同时呈现 `glob` 与 `grep` 搜索软链目录（`node_modules`、`libs`）与被 `.gitignore` 忽略目录（`vendor/third-party`）的示例 |
