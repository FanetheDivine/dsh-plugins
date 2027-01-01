# Issues: 003-rdt-cases

| ID | Date | Summary | Classification | Route | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| I-001 | 2027-01-01 | 扩展真机测试通用库以涵盖各插件所需能力：创建指定预设会话、调用任意工具、单 step 并行调用多个工具、连续控制单 turn 内多个 step，并将包内重复样板与自定义能力收口到通用脚本 | New Requirement | `/speckit-specify` | Resolved | 涉及 `.agents/skills/real-device-test/scripts/`、`tests/rdt-*.test.ts` 及 `packages/{better-mcp,meta-tools,template,practical-tool-bundle,skill-folder,lark-bridge}/rdt/`；全仓 `pnpm full-check` 与 5 个受改造包隔离真机后端/浏览器回归全通 |
