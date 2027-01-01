# Session Control HTTP Contract

所有路由注册在 `lark-super-agent` 行，只接受回环来源与同源 `Origin`，存在 `ctx.connection` 时调用 `requestRejection`。响应沿用插件 JSON 信封：

```json
{ "ok": true, "data": {} }
```

```json
{ "ok": false, "error": { "code": "not-managed", "message": "session s1 is not managed" } }
```

## GET /lark-super-agent/session/status

- 方法：`GET`
- 作用：返回 `lark-super-agent` 行可用状态与当前被接管会话摘要。

成功响应 `data`：

```json
{
  "active": true,
  "available": true,
  "tasks": [
    { "id": "task-20260102000000-0001", "title": "修复登录", "sessionId": "session-1" }
  ],
  "dispatchSessionId": "dispatch-session"
}
```

- 路由被卸载后浏览器请求按不可用处理。
- `available` 为 false 时 `tasks` 为空，`dispatchSessionId` 保留可读值。
- 路由不返回工作区路径、台账错误或内部诊断。

## POST /lark-super-agent/session/manage

- 方法：`POST`
- 请求体上限：16 KiB JSON。
- 请求体：

```json
{ "sessionId": "session-1", "action": "toggle" }
```

- `action` 取值：`takeover`、`release`、`toggle`。
- 成功响应 `data`：

```json
{
  "sessionId": "session-1",
  "action": "takeover",
  "taskId": "task-20260102000000-0001",
  "title": "修复登录"
}
```

- 错误状态码：请求体、字段或前置条件错误为 400；非回环或来源不符为 403；未分类内部错误为 500 且只返回通用信息。
- 动作完成后不发送立即消息、不调用接管补发上报、不唤醒调度会话；变化写入调度工作区 `session-changes.json`。
