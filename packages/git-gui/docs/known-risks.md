# 已知风险

本文件记录 `dsh-plugin-git-gui` 独有的运行约束与范围说明。

## 本包共享宿主实例

- 运行时依赖宿主提供的 `@deepseek-ai/cordis` 与 `@deepseek-ai/schemastery`，在 `tsdown.config.ts` 的 `neverBundle` 中保持 external，避免产生第二份实例导致类型判断或服务注入失效。
- 浏览器构建保持 `PLATFORM_MODULES` 为 external，其余代码内联至 `dist/client.js`。

## 当前功能范围

- 当前 `0.1.0` 版本为最小可装载占位包，仅验证宿主激活、前端字典注册与插件页元数据展示，不包含具体 Git 命令执行或侧边栏界面。
