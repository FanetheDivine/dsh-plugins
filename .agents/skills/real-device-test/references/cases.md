# 用例推导与报告

功能会变化，用例每轮按目标包改动现场推导。各包现有用例清单位于对应 `packages/<pkg>/rdt/cases.md`。

## 推导方法

1. 列出目标包相对 `origin/main` 的改动：

   ```sh
   git log origin/main..HEAD --oneline -- packages/<pkg>
   ```

   结合 `.changeset/*.md` 与 `git diff` 判断每个改动是否涉及宿主交互：
   - 工具注册与执行。
   - 事件监听与中间件。
   - 配置解析与热更新。
   - 宿主服务调用（如 `llm`、`sessions`、`tools`、`workspaceRegistry`、`mcpManager`）。
   - 前端展示（如工具卡片、插件详情页、配置表单、侧栏按钮）。
2. 为每个交互设计模拟步骤或内联指令，覆盖成功与失败路径。
3. 以会话落盘事件为依据写后端断言。
4. 为每个用户可见界面元素编写浏览器流程，用元素断言与截图双重取证。

## 新增用例

- 后端用例：在 `packages/<pkg>/rdt/run-test.ts` 中增加一个 `check('<编号> <名称>', fn)`，并同步记录到 `packages/<pkg>/rdt/cases.md`。
- 定向回复与工具调用：优先直接使用内联控制指令 `MOCK_TEXT:`、单/多段 `MOCK_TOOL:`、`MOCK_STEP` 与 `MOCK_ERROR:`（见 [SKILL.md](../SKILL.md#控制模型响应内联指令)）。
- 超出通用内联指令的包专属模拟行为：在 `packages/<pkg>/rdt/mock-provider.ts` 中扩展自定义规则并在 `packages/<pkg>/rdt/env-config.ts` 中挂载。
- 浏览器用例：在 `packages/<pkg>/rdt/browser-test.ts` 中增加一个 `check`，并同步记录到 `packages/<pkg>/rdt/cases.md`。

## 热更新验证

每次真机至少做一次，步骤固定（各包具体验证点见 `packages/<pkg>/rdt/cases.md`）：

1. 记录 GUI 进程号，确认目标插件已加载。
2. 修改目标包 `packages/<pkg>/src/` 中一处工具说明或界面文案。
3. 运行 `pnpm --filter <pkg-name> build`，等待宿主热替换完成。
4. 在隔离 GUI 中触发对应工具或刷新配置页。
5. 断言：输出或界面呈现新文案；GUI 进程号不变；会话可继续。
6. 还原修改并重新构建。

报告里单列一节记录结论与截图。

## 常用断言依据

| 依据 | 获取方式 |
| --- | --- |
| 插件状态 | `entry.fiber.state`：`2` 为已激活，`3` 为 `apply` 抛错 |
| 落盘事件 | `agent.session.snapshotEvents()`，按 `type` 过滤 |
| 工具结果 | `tool/result` 事件的 `data.message` |
| 工具报错 | `data.message.isError === true` 或 `data.error` 存在 |
| 模型请求 | `adapter.calls` 或 profile 目录的 `requests.jsonl` |
| 请求携带的工具 | 请求的 `tools` 字段 |
| 同源路由 | `app.get('webServer').getOrigin()` 加 `connection.authenticatedUrl()` 换取的会话 cookie |

## 报告结构

全部用例通过后保留隔离 GUI 运行，并在报告中填写「人工审查」一节。

```markdown
# 真机测试报告 <pkg-name>@<版本> <commit>

## 环境
- 目标包：
- 宿主版本：
- 隔离 DSH_HOME：
- 隔离工作区：
- profile：
- 浏览器：

## 人工审查
- 隔离 GUI URL：
- 状态文件：
- 审查结束后清理命令：`node .agents/skills/real-device-test/scripts/gui-down.ts --profile <PROFILE> --clean`（自定义目录使用 `--state "<STATE_FILE>"`）

## 后端用例
| 用例 | 结果 | 关键断言 |

## 浏览器流程
| 流程 | 结果 | 截图 |

## 热更新验证
| 项目 | 结果 | 依据 |

## 发现的问题

## 产物
- results.json、browser-results.json、requests.jsonl、会话目录、截图路径
```
