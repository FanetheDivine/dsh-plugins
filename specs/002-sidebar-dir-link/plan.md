# Implementation Plan: 侧栏目录文件资源打开重定向

**Branch**: `fix/002-sidebar-dir-link` | **Date**: 2027-01-02 | **Spec**: [spec.md](./spec.md)

## Summary

在侧栏能力增强中可逆包装宿主 `sidebarRight.openResource` 与 `openResourceIn`，对本地文件资源地址异步调用既有 `/ops/resolve` 判定文件系统类型；目标为目录时按路径栏既有规则打开或聚焦原生工作区文件 Tab 或目录浏览 Tab，文件、远程地址与解析失败保持宿主原行为。

## Technical Context

**Language/Version**: TypeScript (Node.js >= 24.9.0, pnpm 11 workspace)
**Affected Packages**: `packages/practical-tool-bundle`
**Primary Dependencies**: 现有 `@deepseek-ai/dsh-util-workspace-path` 与包内侧栏模块；不新增依赖
**Build & Quality**: tsdown, Biome, TypeScript (`pnpm --filter dsh-plugin-practical-tool-bundle full-check`)
**Testing**: Vitest `test:code` 新增注入式单测 + 隔离真机浏览器用例
**Target Platform**: DSH Web GUI Client (`dist/client.js` 与 `client.sidebar-file-tools.js`)
**Constraints**: 不修改对话区 Markdown 渲染；拦截可逆；不新增界面文案与配置项；远程执行主机回退宿主行为；提交文件不含本机绝对路径

## Constitution Check

| Gate | Status | Notes |
| --- | --- | --- |
| Principle I (宿主依赖版本) | PASS | 不新增或升级依赖，复用现有 `@deepseek-ai/dsh-util-workspace-path` 与包内模块 |
| Principle II (测试原则) | PASS | 单测用注入解析器与假侧栏，纯 Node 确定性执行；前端行为补隔离真机浏览器用例 |
| Principle III (文档结构与规范) | PASS | 更新 README、`docs/how-it-works.md`、`docs/known-risks.md`、`rdt/cases.md` 并添加 changeset；文档保持单向引用 |
| Principle IV (质量门禁) | PASS | 交付前运行受影响包 `full-check` 与真机用例 |
| Principle V (公开引用与敏感信息) | PASS | 规格、测试与文档使用仓库相对路径和占位路径，不写本机绝对路径 |
| Principle VI (前端 UI 与国际化) | PASS | 不新增组件、样式与用户可见文案，复用宿主原生 `files` Tab 与现有目录浏览 Tab |
| Principle VII (脚本规范与输出克制) | PASS | 不改脚本 |
| Principle VIII (工具变更性能与引用稳定) | PASS | 不涉及工具注册与工具影子 |
| Package `AGENTS.md` Constraints | PASS | 改动属于体验优化行的侧栏能力增强，遵循包内文档索引与风险记录归属 |

## Project Structure

### Documentation (this feature)

```text
specs/002-sidebar-dir-link/
├── spec.md
├── research.md
├── plan.md
├── data-model.md
├── quickstart.md
└── tasks.md
```

### Source Code (monorepo paths)

```text
packages/practical-tool-bundle/
├── src/client/sidebar-file-tools/dir-resource-open.ts   # 新增：地址解析、目录判定与可逆包装
├── src/client/sidebar-file-tools/index.tsx              # 挂载与清理目录资源打开重定向
├── tests/client-sidebar-dir-resource.test.ts            # 新增：单元测试
├── rdt/browser-test.ts                                  # 新增真机点击目录链接用例
├── rdt/cases.md                                         # 新增用例说明
├── docs/how-it-works.md                                 # 侧栏能力增强机制补充
├── docs/known-risks.md                                  # 宿主契约与回退边界补充
└── README.md                                            # 用户可见能力补充
.changeset/                                              # 新增发布声明
```

## Function Boundaries & Testability

- `[Unit: Function I/O]` 纯逻辑：解析文件资源地址为本地目标、跳过远程与非法地址、构造目录打开计划、比较工作区根目录与透传放置选项。
- `[Unit: Function I/O]` 注入适配：包装器接收路径解析函数与假 `sidebarRight`，覆盖目录改道、目录复用聚焦、文件回退、解析失败、远程跳过、重复打开与卸载还原。
- `[Real-Device: DSH]` 宿主集成：真实对话消息目录路径链接点击后侧栏出现目录浏览 Tab、无错误文件 Tab；文件链接保持原文件预览。
- 依赖归属：全部复用现有包内模块与已声明依赖，不新增 bundled 或 external 依赖。

## Real-Device Verification Plan

- 必须执行隔离真机测试：在 `packages/practical-tool-bundle/rdt/cases.md` 增加浏览器用例，并在 `rdt/browser-test.ts` 用 `MOCK_TEXT` 生成目录路径 Markdown 链接，点击后断言侧栏目录浏览 Tab 出现且不存在对应错误文本预览 Tab，再验证文件链接保持原行为。
- 运行 `node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json`、`run-test.ts`、`gui-up.ts` 与 `browser-test.ts`，全部通过后按 skill 要求保留或清理隔离 GUI。

## Complexity Tracking

无宪章违反项。
