# Issues: 更好的 grep & glob 显式路径搜索增强

| ID | Date | Summary | Classification | Route | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| I-001 | 2027-01-01 | 真机展示用例 E12（及 E10 样例）需补充 `grep` 与 `glob` 成功搜索符号链接目录以及被 `.gitignore` 忽略目录的完整示例 | Implementation Gap | `/speckit-converge` | Resolved | 已在 `packages/practical-tool-bundle/rdt/browser-test.ts` 与 `cases.md` 扩展 E10（22 组）与 E12 展示会话（9 组，含 `node_modules`、`libs` 软链目录及 `vendor/third-party` `.gitignore` 忽略目录的 `glob`/`grep` 调用），并通过 `full-check` 与隔离真机测试（35/35） |
