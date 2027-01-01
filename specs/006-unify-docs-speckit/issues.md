# Issues: 006-unify-docs-speckit

| ID | Date | Summary | Classification | Route | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| I-001 | 2027-01-01 | 根 `AGENTS.md` 的「包含的包」表格移除「包内入口」列（宿主进入目录自动注入子包 `AGENTS.md`） | Spec Mismatch | `/speckit-specify` → Phase 8 | Resolved | `root`（`AGENTS.md`、`docs/documentation.md`、`tests/package-agents-docs.test.ts`） |
| I-002 | 2027-01-01 | 根 `AGENTS.md` 的「常用命令」移除「隔离真机测试」条目（由 `real-device-test` skill 提供） | Spec Mismatch | `/speckit-specify` → Phase 8 | Resolved | `root`（`AGENTS.md`） |
| I-003 | 2027-01-01 | 根 `AGENTS.md` 与全部 6 个子包 `AGENTS.md` 的「文档索引」移除 `README.md`（面向终端用户），根 `AGENTS.md` 移除各包专属说明索引行 | Spec Mismatch | `/speckit-specify` → Phase 8 | Resolved | `root`、`packages/*/AGENTS.md`、`docs/documentation.md`、`.specify/constitution.md`、`tests/package-agents-docs.test.ts` |
| I-004 | 2027-01-01 | 根 `AGENTS.md` 的「主流程」表格恢复原状（仅第 5 步与第 7 步保留说明列） | Spec Mismatch | `/speckit-specify` → Phase 8 | Resolved | `root`（`AGENTS.md`） |
| I-005 | 2027-01-01 | 移除 `packages/practical-tool-bundle/AGENTS.md` 中无用的中文标题「DSH实用工具组合包」 | Spec Mismatch | `/speckit-specify` → Phase 8 | Resolved | `packages/practical-tool-bundle` |
| I-006 | 2027-01-01 | 移除全部子包 `AGENTS.md` 中已进入宪章或开发/技术文档的「专属约束」与重复约束条目 | Spec Mismatch | `/speckit-specify` → Phase 8 | Resolved | `packages/*/AGENTS.md`、`tests/package-agents-docs.test.ts` |
| I-007 | 2027-01-01 | 根 `AGENTS.md`「写作规范」删除「禁用两类句式」子列表及「关于 issue 的说明」冗余示例，保持前序提交精简版 | Spec Mismatch | `/speckit-specify` → Phase 8 | Resolved | `root`（`AGENTS.md`） |
