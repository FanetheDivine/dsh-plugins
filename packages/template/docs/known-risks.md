# 已知风险

本文件记录 `dsh-plugin-template` 独有的运行风险与宿主升级核对项。

## 本包共享宿主实例

- 本模板运行时依赖宿主提供的 `cordis`、`dsh-tools` 与 `zod`，在 `tsdown.config.ts` 的 `neverBundle` 中保持 external，避免产生第二份实例导致类型判断与服务注入失效。

## 前端槽位与配置页键

- 示例行依赖 `conversation.composer.dock` 槽位；宿主调整槽位名或位置时需同步更新注册点。
- 配置页使用 `plugins.row.config` 槽位，键为 `dsh-plugin-template#dsh-plugin-template`；复制到新插件包或修改行 id 时两处需同步修改。

## 工具声明 `z.toJSONSchema` 核对

宿主当前枚举工具声明时拒绝 `z.toJSONSchema` 输出中的不可枚举 `~standard` 键。每次升级 `@deepseek-ai/dsh` 版本时核对：

1. 检查宿主是否已接受 `z.toJSONSchema` 的直接输出（`tests/tool-schema.test.ts` 断言其当前通不过无损 JSON 校验）。
2. 若宿主已接受：
   - 删除 `src/demo-tool.ts` 中的 `ECHO_PARAMETERS`、键同步类型断言与 `tests/support/lossless-json.ts`。
   - 将 `parameters` 改为 `z.toJSONSchema(ECHO_ARGS_SCHEMA)` 剔除 `$schema` 后的结果。
   - 删除 `tests/tool-schema.test.ts` 中的一致性断言与原始输出失败断言。
