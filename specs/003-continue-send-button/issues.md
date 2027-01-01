# Issues

| ID | Date | Summary | Classification | Route | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| I-001 | 2027-01-02 | 宿主 `session.prompt([], 'queue')` 只允许可继续报错会话，普通完成、手动中止与其它错误状态的非 text 继续被拒绝 | Spec Mismatch | `/speckit-specify` | Resolved | `packages/practical-tool-bundle`；规格补充宿主路由提交空 retry 用户消息，保持「继续会话」语义 |
| I-002 | 2027-01-02 | 删除开关说明中的继续方式描述，并将文本继续消息改为 `continue your work` | New Requirement | `/speckit-specify` | Resolved | `packages/practical-tool-bundle`；同步配置说明、发送内容、测试、文档与真机用例 |
| I-003 | 2027-01-02 | 将文本继续消息改为更常用的英文 `continue` | New Requirement | `/speckit-specify` | Resolved | `packages/practical-tool-bundle`；同步规格、发送内容、测试、文档与真机用例 |
