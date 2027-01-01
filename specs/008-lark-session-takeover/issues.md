# Issues

| ID | Date | Summary | Classification | Route | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| I-001 | 2027-01-02 | 斜杠命令改为单个 `/manage`，按当前状态接管或取消接管 | Spec Mismatch | `/speckit-specify` | Resolved | `packages/lark-bridge`；替代原 `/takeover` 与 `/release` 两个命令 |
| I-002 | 2027-01-02 | 界面接管不立刻通知调度会话，改为类似日志记录供其查看变化 | Spec Mismatch | `/speckit-specify` | Resolved | `packages/lark-bridge`；不唤醒调度会话，下一次 pre-step 注入变化记录 |
| I-003 | 2027-01-02 | 本次会话接管入口与视觉标识功能归属 `lark-super-agent` 行 | Spec Mismatch | `/speckit-specify` | Resolved | `packages/lark-bridge` 的 `lark-super-agent` 行；该行停用时入口、路由与样式不生效 |
| I-004 | 2027-01-02 | 会话菜单接管动作文案改为「接管会话」 | Spec Mismatch | `/speckit-specify` | Resolved | `packages/lark-bridge`；去掉原「接管此会话」中的「此」 |
| I-005 | 2027-01-02 | `/manage` 命令名称改为「接管」，描述改为「由调度会话接管此会话，或取消接管」 | Spec Mismatch | `/speckit-specify` | Resolved | `packages/lark-bridge`；命令候选标题与说明 |
