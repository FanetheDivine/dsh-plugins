# 本包真机常见问题

仅记录 `dsh-plugin-lark-bridge` 独有的隔离真机排障条目。

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 打开隔离 GUI 后弹出 `AuthOverlay` 未连接浮层遮挡对话输入 | 隔离环境未配置有效本机 `lark-cli` 凭据 | `rdt/browser-test.ts` 在操作前先关闭初始弹窗 |
| 插件页按行标题找不到子行配置入口 | 多行插件的子行标题来自 `rows/<行>/locale/<语言>.json` 的 `meta.title` | 按 `locale/<语言>.json` 与 `rows/<行>/locale/<语言>.json` 拼接按钮标签，缺失时回落行 id |
