# Data Model: lark-bridge 会话接管入口与视觉标识

## SessionChangeRecord

调度工作区 `session-changes.json` 中保存一条界面接管变化记录。文件结构为 `{ "version": 1, "changes": [...] }`。

| 字段 | 类型 | 规则 |
| --- | --- | --- |
| `id` | string | 非空唯一标识，形如 `<taskId>:<action>:<time>` |
| `time` | string | 可解析的带时区 ISO 时间 |
| `action` | `'takeover' \| 'release'` | 界面执行的动作 |
| `sessionId` | string | 非空会话标识 |
| `taskId` | string | 非空任务标识 |
| `title` | string | 非空单行任务或会话标题 |

状态变化：

1. 界面接管创建任务后追加 `action: 'takeover'` 记录。
2. 界面取消接管结束任务后追加 `action: 'release'` 记录；任务归档不删除该记录。
3. 调度会话下一次 `agent/pre-step` 注入未被事件日志覆盖的记录。
4. 事件日志出现对应 `<session_change id="...">` 标记后，记录从文件删除，后续不重复注入。
5. 文件缺失或校验失败时按空记录处理，后续写入覆盖恢复。

校验规则：

- `version` 必须为 1，`changes` 必须为数组。
- 每条记录字段类型正确，`action` 只取两个枚举值，时间为有限日期。
- 同一 `id` 重复追加时跳过，不产生重复记录。
- 任一记录非法时整份文件按空处理，避免向调度会话注入损坏数据。

## SessionControlStatus

`GET /lark-super-agent/session/status` 返回的浏览器状态快照。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `active` | `true` | 路由存在代表 `lark-super-agent` 行已启用 |
| `available` | boolean | 调度工作区已配置且任务台账可读 |
| `tasks` | `{ id, title, sessionId }[]` | 当前未结束任务摘要；台账不可用时为空 |
| `dispatchSessionId` | string \| null | 桥接状态文件记录的调度会话标识 |

客户端快照与之对应，额外保存 `loaded` 表示是否收到过一次有效响应；首次请求失败或路由缺席时 `active` 为 false，网络错误时保留上一份快照。

## SessionControlRequest

`POST /lark-super-agent/session/manage` 请求体。

| 字段 | 类型 | 规则 |
| --- | --- | --- |
| `sessionId` | string | 去除首尾空白后非空 |
| `action` | `'takeover' \| 'release' \| 'toggle'` | 菜单传显式动作，`/manage` 传 `toggle` |

服务端按当前台账决定动作：`toggle` 在会话已有未结束任务时执行取消接管，否则执行接管。`release` 在会话未被接管时返回 `not-managed`，`takeover` 在会话已被接管时返回 `already-managed`。

## SessionControlResult

成功响应的数据。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `sessionId` | string | 被操作的会话 |
| `action` | `'takeover' \| 'release'` | 实际执行的动作 |
| `taskId` | string | 建立或被结束的任务标识 |
| `title` | string | 任务标题 |

## Error Codes

| 错误码 | 含义 |
| --- | --- |
| `invalid-request` | 请求方法、JSON 或字段结构非法 |
| `invalid-session` | 会话标识为空 |
| `dispatch-session` | 目标为调度会话，不能接管 |
| `archived-session` | 目标会话已归档，不能直接接管 |
| `already-managed` | 会话已被接管 |
| `not-managed` | 会话未被接管 |
| `session-not-found` | 目标会话不存在 |
| `workspace-unavailable` | 调度工作区未配置或不可用 |
| `ledger-invalid` | 任务台账校验失败 |
| `service-unavailable` | 宿主会话服务不可用 |
| `internal` | 未分类内部错误，不返回原始详情 |

## Client State Transitions

1. 客户端启动控制器并轮询状态接口。
2. 收到有效响应时更新 `active`、`available`、`tasks`、`dispatchSessionId`；状态不变时不通知订阅者。
3. 状态接口返回非成功响应或非法 JSON 时将 `active` 置为 false 并清空任务，用于响应 `lark-super-agent` 行停用。
4. 网络异常保留上一份状态。
5. 菜单或 `/manage` 调用操作接口成功后立即刷新状态；失败时只显示本地化错误，不改变本地状态直到下一次轮询。
6. 会话已归档的判定读取工作区服务快照，服务缺席时由服务端返回 `archived-session` 兜底。
