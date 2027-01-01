# Research: Add `dsh-plugin-git-gui` Placeholder Package

## Repository Findings

- 新包创建与配置规范位于 `docs/template-conversion.md`：目录为 `packages/<short-name>`，包名为 `dsh-plugin-<short-name>`，初始版本 `0.1.0`，移除 `private: true`，依赖统一使用根 `pnpm-workspace.yaml` 的 `catalog:`。
- 首次发布到 npm 与 Trusted Publishing 配置流程位于 `docs/development.md` 的「首次配置 npm Trusted Publishing」节：本地登录后在目标包目录打包发布 `0.1.0`，随后执行 `npm trust github dsh-plugin-git-gui --repo FanetheDivine/dsh-plugins --file publish.yml --allow-publish -y` 并用 `npm trust list dsh-plugin-git-gui` 验证。
- 本机 npm CLI 已登录为 `fane_the_divine`，npm registry 校验 `dsh-plugin-git-gui` 返回 HTTP 404（可用）。
- 根级测试 `tests/package-agents-docs.test.ts` 校验：
  - `packages/` 目录列表精确匹配（当前为 6 个包，新增 `git-gui` 后需同步更新为 7 个包）。
  - 每个子包均须包含 `AGENTS.md`、`README.md`、`docs/*.md` 与 `rdt/cases.md`，且 `AGENTS.md` 100% 索引包内 `docs/` 与 `rdt/` 文档、不链接 `README.md`、禁止反向引用根目录或越界链接。
- 根级测试 `tests/dependency-versions.test.ts` 校验所有子包的 `@deepseek-ai/dsh-*` 依赖通过 `catalog:` 引用且锁文件单一版本解析。
- 根级 `tsconfig.scripts.json` 自动纳入 `packages/*/rdt`、`packages/*/tsdown.config.ts` 与 `packages/*/vitest.config.ts`，新包的上述文件须满足严格 TypeScript 与 `erasableSyntaxOnly` 要求。
- 根文档 `AGENTS.md`、`README.md` 与 `docs/development.md` 均维护仓内插件包清单，新增 `packages/git-gui` 后需同步登记。
- 参考脚手架位于 `packages/template/`，包含宿主入口、浏览器入口、中英双语元数据与前端字典、tsdown 双组构建（宿主 ESM + 浏览器 CJS 包装）、单测、产物新鲜度与 `npm pack --dry-run` 进出包边界测试以及隔离真机测试脚本。
- 根据 `.specify/constitution.md`：
  - 原则 III：公开包 `README.md` 开头须依次包含插件名、shields.io npm 版本徽标（链接 npmjs.com 包页）与简介；初始 `0.1.0` 直接发布到 npm 并绑定 Trusted Publisher，不添加 `.changeset/*.md` 以免合并 `main` 后立即触发多余的 `0.1.1` 升版 PR。
  - 原则 IV：终端插件包 `build` 开启 `tsdown --minify` 且不输出 `.d.ts`；改动根级测试与锁文件时须通过全仓 `pnpm full-check`。
  - 原则 VI：中英文 `locale/*.json` 与 `src/client/locales.ts` 键集一致，英文采用 sentence case，用户可见文案不含破折号或括号补充解释，不含零宽空格与 BOM。
  - 原则 VII：独立可执行的 `rdt/*.ts` 脚本须包含 `#!/usr/bin/env node`、LF 行尾、Git 索引 `100755` 可执行位及 `-h` / `--help` 说明。

## Technical Decisions

### Decision 1: 最小可装载骨架而非复制模板演示功能

- **Decision**: `packages/git-gui` 保留干净的宿主入口（`name`、`inject: []`、`Config: Schema.object({})`、`apply`）与浏览器入口（仅按需等待 `locale` 服务并注册 `dsh-plugin-git-gui` 中英双语字典），不包含模板中的 `demo_echo` 工具、示例槽位与演示配置表单。
- **Rationale**: 作为 `0.1.0` npm 占坑公开包，用户若安装启用不应看到无关的 `demo_echo` 工具或示例按钮；最小骨架依然满足 DSH 插件加载契约、`tsdown --minify` 双组构建与后续扩展需求。
- **Alternatives considered**: 直接保留 `packages/template` 全部示例代码并重命名 — 会在正式公开包中暴露无意义演示功能，已被排除。

### Decision 2: 最小 `devDependencies` 与全量 `catalog:` 锁定

- **Decision**: `packages/git-gui/package.json` 仅声明实际需要的开发依赖（`@biomejs/biome`、`@deepseek-ai/cordis`、`@deepseek-ai/dsh-client-locale`、`@deepseek-ai/dsh-client-ui-slots`、`@deepseek-ai/schemastery`、`@types/node`、`playwright`、`tsdown`、`typescript`、`vitest`），全部使用 `catalog:`；运行时 `dependencies` 留空。
- **Rationale**: 严格符合宪章原则 I（全部 `@deepseek-ai/*` 走 `catalog:`），避免引入无关依赖并保证 `pnpm-lock.yaml` 零多版本冲突。
- **Alternatives considered**: 照搬 `packages/template` 全部 28 项依赖 — 引入大量未使用的 React/UI 依赖，冗余且增加维护面。

### Decision 3: 隔离真机最小装载验证与发布流程

- **Decision**: 为 `packages/git-gui/rdt/` 实现最小后端用例（A1 隔离装载与 `dist/index.mjs` 哈希对齐）与浏览器用例（C1 插件页已安装且启用 + 中英文标题展示、C2 控制台零报错）。通过 `pnpm full-check` 与隔离真机验证后，使用 `pnpm pack` 产出 tarball，确认无 `catalog:` / `workspace:*` 残留，再运行 `npm publish <tarball> --access public` 发布 `0.1.0` 并执行 `npm trust github dsh-plugin-git-gui --repo FanetheDivine/dsh-plugins --file publish.yml --allow-publish -y`。
- **Rationale**: 符合宪章原则 II（涉及宿主装载与前端客户端的变更必须执行四重隔离真机测试）及 `docs/development.md` 的首次发布与 Trusted Publishing 流程。
- **Alternatives considered**: 直接在包目录运行 `npm publish` — `npm publish` 不会替换 `catalog:` 协议，必须先经 `pnpm pack` 解析后再发布。
