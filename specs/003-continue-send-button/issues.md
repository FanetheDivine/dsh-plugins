# Issues

| ID | Date | Summary | Classification | Route | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| I-001 | 2027-01-02 | 宿主 `session.prompt([], 'queue')` 只允许可继续报错会话，普通完成、手动中止与其它错误状态的非 text 继续被拒绝 | Spec Mismatch | `/speckit-specify` | Resolved | `packages/practical-tool-bundle`；规格补充宿主路由提交空 retry 用户消息，保持「继续会话」语义 |
