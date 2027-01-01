# 本包真机常见问题

仅记录 `dsh-plugin-skill-folder` 独有的宿主契约与浏览器排障条目。

## 宿主契约

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 会话没有 `<available_skills>`，`skill` 与 `skill_search` 仍在工具列表 | 根作用域启用了 `tool-skill`，其目录监听删除了 preset 加入的目录消息 | 停用根作用域 `tool-skill`，技能工具交由 agent preset 提供；详见 [known-risks.md](../docs/known-risks.md#根作用域技能插件与-agent-preset-冲突) |
| 多次运行报 `SessionAlreadyExistsError` | 固定 `sessionId` 与上轮落盘会话冲突 | `rdt/run-test.ts` 启动时清理 `test-sessions` |

## 浏览器选择器与排障

| 元素 | 定位方式 |
| --- | --- |
| 包详情入口 | `getByRole('button', { name: '查看 <显示名>' })` |
| 技能文件夹配置页 | `[data-skill-folder-page]`、`[data-skill-folder-options]`、`[data-ungrouped]`、`[data-folder-card="<文件夹名>"]`、`[data-skill-chip="<技能名>"]` |
| 搜索选项输入框 | 按标签定位：默认返回数量、摘要长度上限 |

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 配置页读不到技能列表 | 全局技能列表路由依赖 `connection` 服务，服务缺失或鉴权失败时页面显示 `role="alert"` 提示 | 先跑后端 B8 确认路由可用，再排查页面 |
| 数值输入框找不到 | 两个数值字段渲染为 `type="text"` 加 `inputMode="numeric"`，非 `type="number"` | 按标签定位，断言 `inputmode` 与取值 |
| 文件夹名称输入框改名后断言失效 | 卡片以下标定位，改名后 `data-folder-card` 属性值随之变化 | 改名后按新名称重新定位卡片 |
