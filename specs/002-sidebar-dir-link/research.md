# Research: 侧栏目录文件资源打开重定向

## Repository Findings

- 对话区本地路径 Markdown 链接由宿主 `MarkdownDelegateProvider` 的 `openFile` 处理；宿主把链接目标构造成 `dsh-resource://file/session/<sessionId>/<path>` 后直接调用 `sidebarRight.openResource`，不区分目标是文件还是目录。
- `sidebarRight.openResource` 与 `sidebarRight.openResourceIn` 通过 `sidebarRightTabs` 注册表认领资源地址；宿主文本预览类型认领 session 作用域的 `dsh-resource://file/...` 地址，点击目录路径时打开文件预览 Tab 并因目录无法按文本读取而失败。
- 侧栏能力增强通过 `sidebarRightTabs` 注册目录浏览 Tab 类型 `dsh-sft-dir-browser`（`packages/practical-tool-bundle/src/client/sidebar-file-tools/sft-styles.ts`），并在 `folder-open.ts` 提供已打开目录 Tab 查找与聚焦逻辑。
- 路径栏跳转把等于会话工作区根目录的目标切到宿主原生 `files` Tab，把其他有效目录打开为目录浏览 Tab，并复用同目录已打开 Tab（`packages/practical-tool-bundle/src/client/sidebar-file-tools/path-bar-edit.tsx`）。
- 宿主文件操作路由 `/ops/resolve` 通过 `apiResolvePath` 返回目标绝对路径与文件系统类型 `file` / `directory`（`packages/practical-tool-bundle/src/client/sidebar-file-tools/file-ops-api.ts`、`packages/practical-tool-bundle/src/sidebar-file-tools/file-ops.ts`）。
- 本包已有可逆包装宿主服务方法的先例：`packages/practical-tool-bundle/src/git-bash-utf8.ts` 保留原属性描述符，在卸载时按引用相等校验还原。
- 侧栏能力增强在 `packages/practical-tool-bundle/src/client/sidebar-file-tools/index.tsx` 通过 `ctx.inject(['sidebarRight', 'sidebarRightTabs'])` 挂载并在 `ctx.effect` 清理。
- 用户明确要求不修改 Markdown 渲染，只在侧栏能力增强内处理目录资源打开的落点。
- 现有侧栏单测覆盖地址解析、路径栏跳转与文件操作纯逻辑，见 `packages/practical-tool-bundle/tests/client-sidebar-file-tools.test.ts`、`packages/practical-tool-bundle/tests/client-sidebar-file-ops.test.ts` 与 `packages/practical-tool-bundle/tests/client-path-bar-edit.test.ts`。
