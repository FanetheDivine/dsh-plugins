# DSH 实用工具组合包

[![npm version](https://img.shields.io/npm/v/dsh-plugin-practical-tool-bundle)](https://www.npmjs.com/package/dsh-plugin-practical-tool-bundle)

让 DSH 变得更好用

## 简洁模式

精简工具与提示词的轻量对话预设，支持按需开关 `subagent` / `send_message` 与 `web_fetch` / `web_search` 工具。

## Agent 优化

- 修剪工具 Schema
- 允许 Shell 并行
- 用 Git Bash 替代 pwsh
- 更好的后台任务，不会阻塞主会话
- 更简单地切换工作区目录
- 更好的 grep & glob：`pattern` 与 `include` 相对 `path` 匹配

## 体验优化

- 右栏能力增强，增加多种文件系统能力
- 对话中的目录路径链接在右栏打开目录浏览
- 允许 Shell 始终保持连接
- 禁止过渡动画
- 加载项目 Claude 技能
- 推理报错自动重试
- 非正常结束 Turn 允许 Fork
- 经典 Markdown 样式
- 更宽的右栏
- 有消息会话空闲时一键继续会话并回到最新输出

## 小工具

- 重启按钮：侧栏底部一键重启，悬停或聚焦立即显示提示。
- 清理会话按钮：侧栏底部清理空闲会话，悬停或聚焦立即显示提示。

## 官方插件配置

可视化地配置和关闭官方插件。
