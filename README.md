# dsh-plugins

DeepSeek Harness (DSH) 插件集合 Monorepo：统一工作流、宿主依赖版本与隔离真机测试基础框架，各插件独立打包并按变更触发 CI 与 npm 发布。

## 插件列表

| 包名 | 目录 | 说明 |
| --- | --- | --- |
| `dsh-plugin-practical-tool-bundle` | [packages/practical-tool-bundle](./packages/practical-tool-bundle) | 让 DSH 变得更好用的实用工具合集 |
| `dsh-plugin-skill-folder` | [packages/skill-folder](./packages/skill-folder) | 可视化分组与折叠全局技能 |
| `dsh-plugin-better-mcp` | [packages/better-mcp](./packages/better-mcp) | 可视化管理、OAuth 授权与懒加载 MCP 服务器 |
| `dsh-plugin-meta-tools` | [packages/meta-tools](./packages/meta-tools) | 工作区与会话管理元工具 |
| `dsh-plugin-lark-bridge` | [packages/lark-bridge](./packages/lark-bridge) | 飞书桥接与 Super Agent（依赖 `dsh-plugin-meta-tools`） |
| `dsh-plugin-template` | [packages/template](./packages/template) | 内部插件模板（`private`，不发布到 npm） |

## 快速开始

```sh
pnpm install --frozen-lockfile
pnpm full-check
```

### 单包开发与发布

```sh
# 局部验证某个插件
pnpm --filter dsh-plugin-lark-bridge check
pnpm --filter dsh-plugin-lark-bridge full-check

# 发布某个插件（创建并推送 <pkg-name>@<version> tag）
pnpm release -- lark-bridge patch
```

### 隔离真机测试

```sh
node .agents/skills/real-device-test/scripts/setup-env.ts --pkg lark-bridge --json
node .agents/skills/real-device-test/scripts/run-test.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/gui-up.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/browser-test.ts --profile <PROFILE>
node .agents/skills/real-device-test/scripts/gui-down.ts --profile <PROFILE> --clean
```
