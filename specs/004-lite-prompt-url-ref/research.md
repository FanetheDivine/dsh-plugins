# Research: Lite Prompt Resource References Section

## Repository Findings

- 简洁模式完整静态系统提示词定义在 `packages/practical-tool-bundle/src/codex-behavior/prompts.ts`。
- `buildFileReferencesSection(platform)` 按 `win32` 与 POSIX 分别返回对应平台的引用规范段落，并作为 `buildLiteCompletePrompt` 的最后一段输出。
- `WEB_TOOLS_RULE`（`packages/practical-tool-bundle/src/codex-behavior/prompts.ts`）在 `web` 开关开启时包含 `cite used URLs as Markdown links.`，关闭 `web` 开关时该条目被省略。
- 相关单元测试位于 `packages/practical-tool-bundle/tests/codex-behavior.test.ts`，校验 `buildFileReferencesSection` 在 `win32`/`linux`/`darwin` 下的平台差异、Markdown 链接格式隔离、段落结构与末尾位置。
- 技术文档归属为 `packages/practical-tool-bundle/docs/how-it-works.md`（简洁模式预设节），真机用例 E8 位于 `packages/practical-tool-bundle/rdt/browser-test.ts` 与 `packages/practical-tool-bundle/rdt/cases.md`。
- 本变更修改公开包 `packages/practical-tool-bundle` 的 `src/` 源码，按宪章原则 III 交付前需要添加 `.changeset/*.md`，并按宪章原则 II 同步更新单测（避免测试静态文案原文，改为断言行为与结构契约）。
- 仓库内无其他包通过 `workspace:*` 依赖 `dsh-plugin-practical-tool-bundle`。

## Technical Decisions

### Decision 1: 标题更名为 `## Resource references` 并以共享单源常量组装三段式结构

- **Decision**: 在 `packages/practical-tool-bundle/src/codex-behavior/prompts.ts` 中定义共享常量 `RESOURCE_REFERENCE_RULE`（第 1 条总纲）与 `URL_REFERENCE_RULE`（第 3 条 URL 规则），由 `WINDOWS_RESOURCE_REFERENCES` 与 `POSIX_RESOURCE_REFERENCES` 分别组合各自的本地文件规则（第 2 条），标题统一使用 `## Resource references`，继续由 `buildFileReferencesSection(platform)` 导出。
- **Rationale**:
  - 标题 `## Resource references` 准确对应“资源引用”，且与系统提示词其余段落保持 sentence case 一致。
  - 三段式结构（总纲 `[label](destination)` -> 本地文件 -> URL）层次清晰，消除旧结构中“先写文件再补 URL”的割裂感。
  - 第 1 条与第 3 条共享单源常量，保证 Windows 与 POSIX 两份段落口径严格一致。
  - 保留 `buildFileReferencesSection` 导出名，避免内部调用与测试引入不必要的重命名破坏。
- **Alternatives considered**:
  - 仅在 `## File references` 末尾追加第 5 条 URL 规则：标题与内容范围不匹配且结构冗余，已被 `I-001` 否决。
  - 同步重命名导出函数 `buildFileReferencesSection`：会扩大改动面且对插件运行无额外收益，因此拒绝。

### Decision 2: 单测校验标题与三段式结构契约而非静态文案原文

- **Decision**: 在 `packages/practical-tool-bundle/tests/codex-behavior.test.ts` 中断言 `buildFileReferencesSection` 输出以 `## Resource references` 开头、包含恰好 3 条顶层 `- ` 列表项（第 1 条声明 `[label](destination)` 形式，第 2 条包含平台专属本地文件绝对路径与行号链接示例并维持跨平台隔离，第 3 条包含 `http://`/`https://` 协议与完整协议 URL 链接示例），且两平台第 1 条与第 3 条完全一致、独立于 `subagent`/`web` 开关生效。
- **Rationale**: 严格符合宪章原则 II“禁止测试提示词原文，改为断言纯输入输出结构与行为契约”的约束，核心结构或规则被改坏时断言立即失败。
- **Alternatives considered**:
  - 使用精确整句 `toContain` 断言提示词原文：违反宪章原则 II，因此拒绝。

### Decision 3: 隔离真机测试必要性判定

- **Decision**: 本次变更仅调整纯静态系统提示词字符串内容，不涉及前端 UI、用户交互、DOM、宿主装载、`cordis.patch.yml`、工具注册或前后端 HTTP 通信，因此无需执行隔离真机测试，以 `pnpm --filter dsh-plugin-practical-tool-bundle full-check` 与 `pnpm check:root` 完成全量验证。
- **Rationale**: 宿主装配逻辑与 `codex-behavior/index.ts` 生命周期均未变化，构建与打包契约通过 `test:dist`（含 `dist-freshness` 与 `package-pack`）直接验证。
- **Alternatives considered**:
  - 为纯静态提示词条目补充单独真机用例：收益低且耗时高，已有 E8 覆盖 `codex-behavior` 宿主装载与提示词注入，因此拒绝。
