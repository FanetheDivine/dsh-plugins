# Data Model: 侧栏目录文件资源打开重定向

## 实体

### FileResourceTarget

从打开请求解析出的本地文件资源目标。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `sessionId` | `string \| undefined` | 会话地址取自地址本身，否则回退当前挂载会话 |
| `path` | `string` | 地址中的原始路径或工作区相对路径 |
| `remote` | `boolean` | 地址带 `hostId` 时为远程目标 |

### ResolvedPath

`/ops/resolve` 返回的目标信息。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `absolutePath` | `string` | 规范化正斜杠绝对路径 |
| `kind` | `'file' \| 'directory'` | 文件系统条目类型 |
| `workspaceRoot` | `string \| undefined` | 会话工作区根目录 |

### OpenPlacement

调用方传入并需要透传到新 Tab 的放置选项。

| 字段 | 类型 |
| --- | --- |
| `destination` | `'sidebar' \| 'float' \| undefined` |
| `paneId` | `string \| undefined` |
| `replaceTab` | `string \| undefined` |
| `openMode` | `string \| undefined` |
| `preferNewPane` | `boolean \| undefined` |
| `revealIfOpened` | `boolean \| undefined` |

### DirectoryOpenPlan

目录打开计划。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `kind` | `'files' \| 'dsh-sft-dir-browser'` | 工作区根目录用 `files`，其他目录用目录浏览 |
| `params` | `{ dir: string } \| undefined` | 目录浏览 Tab 的根目录 |
| `placement` | `OpenPlacement` | 透传的侧栏放置选项 |

## 校验与状态迁移

1. 地址不是 `dsh-resource://file/...`、解析失败或 `remote === true`：交给宿主原打开方法。
2. 解析路径失败、目标不存在或既非文件也非目录：交给宿主原打开方法。
3. `kind === 'file'`：交给宿主原打开方法，参数保持不变。
4. `kind === 'directory'` 且 `absolutePath` 等于 `workspaceRoot`：打开或聚焦宿主原生 `files` Tab。
5. `kind === 'directory'` 且存在同根目录的 `dsh-sft-dir-browser` Tab：聚焦已有 Tab。
6. `kind === 'directory'` 且不存在同根目录 Tab：新建 `dsh-sft-dir-browser` Tab，`params.dir` 为绝对路径并透传放置选项。
