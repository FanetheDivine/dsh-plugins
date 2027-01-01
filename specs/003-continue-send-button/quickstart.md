# Quickstart: 有消息会话的发送按钮改为继续按钮

## 单测与静态检查

1. 运行 `pnpm --filter dsh-plugin-practical-tool-bundle test:code`，确认 continue-session 事件判定、动作执行、槽位包装与行配置测试通过。
2. 运行 `pnpm --filter dsh-plugin-practical-tool-bundle check`，确认类型检查、lint 与代码测试通过。
3. 运行 `pnpm --filter dsh-plugin-practical-tool-bundle build`，确认生成 `dist/client.continue-session.js` 且其它产物正常。

## 隔离真机验证

1. 运行 `node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json` 启动隔离宿主与 GUI。
2. 打开普通会话发送一条消息并等待回复完成，确认空闲空输入时发送按钮显示继续三角。
3. 点击继续三角，确认新增一条 `continue your work` 用户消息并开始新回合。
4. 构造最后模型输出非 text 或报错场景，点击继续三角，确认提交空继续请求而不新增文本消息。
5. 手动中止会话后点击继续三角，确认按最后模型输出执行对应继续动作。
6. 在「体验优化」配置面板关闭「快捷继续会话」并保存，确认按钮恢复宿主原生禁用与报错继续行为；重新开启后即时恢复。
