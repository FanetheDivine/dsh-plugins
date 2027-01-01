# Session Change Notice Contract

调度会话下一次 `agent/pre-step` 的消息中，在任务快照或未注入任务日志条目、归档通知之后追加未被事件日志覆盖的 `<session_change>` 块。

## 注入块格式

```xml
<session_change id="task-20260102000000-0001:takeover:2026-01-02T00:00:00.000+08:00" action="takeover" taskid="task-20260102000000-0001" sessionid="session-1" title="修复登录" time="2026-01-02T00:00:00.000+08:00"/>
```

- `id` 用于在调度会话事件日志中判定是否已注入。
- `action` 为 `takeover` 或 `release`。
- `title` 与属性值按 XML 属性规则转义。
- 事件日志的 `user/message` 来源为 `lark-task-log` 时，扫描其中 `<session_change id="…">` 标记。

## 注入语义

- `takeover`：用户在 DSH 界面接管了会话并建立了任务；调度会话可读取任务条目了解详情，不向用户发送重复确认。
- `release`：用户在 DSH 界面取消接管，任务已结束；调度会话不再把它当作活跃任务，不向用户发送通知，也不向会话发送消息。
- 两类记录都不作为用户指令回应，不转发给任务会话。
- 记录注入并写入调度会话事件日志后，从 `session-changes.json` 删除；请求失败未写入事件日志时保留到下一次注入。
