# dsh-plugin-practical-tool-bundle 包专属约束

本文件补充根宪章 [constitution.md](../../.specify/constitution.md) 中仅适用于 `dsh-plugin-practical-tool-bundle` 的原则。

## 工具变更性能与引用稳定

在会话作用域注册工具影子、调整工具限制或包装工具定义的能力 MUST 满足：

- 事件合批：通过 `src/tool-change-coordinator.ts` 的 `subscribeToolsChange()` 监听 `tools/change`。同一批事件中每项能力最多全量同步一次，同步次数与事件数无关。
- 自写入屏蔽：注册、释放影子与调整限制在 `suppressToolsChange()` 内执行，由此产生的事件不触发任何能力重同步。
- 引用稳定：底层工具定义与影子选项未变化时，重同步后复用同一影子对象。根注册表的包装对象按底层对象引用缓存。
- 快照完整：影子读取或包装的宿主字段列入 `src/tool-shadow-reuse.ts` 的源快照，字段变化时重建影子。
- 原始定义：通过 `resolveToolRegistration()` 读取底层定义。
- 验证覆盖：新增受管工具或包装字段时，同步补充引用稳定单测，并通过真机用例 E1 与 E9。

## 宿主 glob 与 grep 的替换

宿主 `glob` 与 `grep` 的 `pattern` 与 `include` 相对会话工作目录匹配，`path` 只限定搜索范围。Agent 优化行的 `betterSearch` 能力重新实现这两个工具，使二者相对 `path` 匹配。

每次更新 `dsh` 版本 MUST 检查新版本 `@deepseek-ai/dsh-tool-fs-search` 的实现：

1. 阅读 `runRipgrep`、`buildGlobCommand` 与 `buildGrepCommand`，确认 ripgrep 的工作目录与 `path` 的传递方式。
2. 运行真机用例 E11。该用例关闭 Agent 优化中的「更好的 grep & glob」开关，并断言宿主 `glob` 的当前行为。
3. 按结论处理：
   - 宿主已相对 `path` 匹配：移除「更好的 grep & glob」能力、Agent 优化配置项 `betterSearch`、对应源码、测试、文档与真机用例，并删除本节。
   - 宿主行为保持现状：核对该能力依赖的宿主导出，并通过真机用例 E10。
