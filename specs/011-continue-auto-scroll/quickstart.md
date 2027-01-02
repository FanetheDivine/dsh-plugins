# Quickstart: 继续会话后自动滚动到对话底部

## 单测与静态检查

1. 运行 `pnpm --filter dsh-plugin-practical-tool-bundle test:code`，确认 continue-session 本地提交回执、失败释放与滚动定位测试通过。
2. 运行 `pnpm --filter dsh-plugin-practical-tool-bundle check`，确认类型检查、lint 与代码测试通过。
3. 运行 `pnpm --filter dsh-plugin-practical-tool-bundle build`，确认 `dist/client.continue-session.js` 产物正常。

## 隔离真机验证

1. 运行 `node .agents/skills/real-device-test/scripts/setup-env.ts --pkg practical-tool-bundle --json` 并启动隔离 GUI。
2. 在新会话发送多轮长回复以产生滚动条，向上滚动到历史位置后等待阅读位置稳定。
3. 在最后模型输出为文本的会话点击继续三角，确认发送 `continue` 用户消息且对话自动滚动到底部并跟随新回复。
4. 在手动中止与报错会话点击继续三角，确认提交空继续请求且对话自动滚动到底部并跟随新回合。
5. 在已位于底部时点击继续三角，确认继续与跟随行为正常。
