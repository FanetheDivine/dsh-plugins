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

## Technical Decisions

### Decision 1: 在 `sidebarRight.openResource` 与 `openResourceIn` 上拦截

- **Decision**: 在侧栏能力增强挂载 `sidebarRight` 服务时，可逆包装其实例上的 `openResource` 与 `openResourceIn`，先解析文件资源地址并判定目录类型，再决定打开目录浏览或交回宿主原方法。
- **Rationale**: 对话区、文本引用、侧栏 Markdown 链接等入口最终都调用这两个方法，单点拦截即可覆盖目录路径链接且不改 Markdown 渲染；与 `git-bash-utf8.ts` 包装宿主流程方法的方式一致，可保留原参数并在卸载时还原。
- **Alternatives considered**:
  - 修改对话区 Markdown 渲染：用户明确禁止。
  - 在 `sidebarRightTabs` 注册更高优先级类型：`canOpen` 只能同步判断地址，无法异步访问文件系统类型。
  - 监听 Tab 创建后替换：会先闪现错误文件 Tab，标题与图标也已按文件渲染。

### Decision 2: 通过既有 `/ops/resolve` 判定目标类型

- **Decision**: 使用 `parseFileAddress` 解析地址，跳过带 `hostId` 的远程地址，调用 `apiResolvePath(sessionId, path)` 获取 `absolutePath`、`kind`、`workspaceRoot`；只有 `kind === 'directory'` 时改道，解析失败、非目录或远程地址按原参数调用宿主方法。
- **Rationale**: `/ops/resolve` 与路径栏共用同一路径解析与 `stat` 逻辑，能识别任意目录名而不依赖扩展名或尾斜杠猜测；失败回退保持文件链接与错误提示不变。
- **Alternatives considered**:
  - 按尾斜杠或点号猜测目录：目录可含点号，无扩展名文件也会被误判。
  - 在浏览器直接 `fetch` 宿主文件 API：现有前端文件操作 API 客户端已封装 `/ops/resolve`。

### Decision 3: 复用路径栏与目录浏览的既有打开规则

- **Decision**: 目录等于会话工作区根目录时打开原生 `files` Tab；其他目录复用 `findExistingDirBrowserTab` 查找并聚焦已有 `dsh-sft-dir-browser` Tab，否则以 `params.dir` 新建；把原打开选项中的 `destination`、`paneId`、`replaceTab`、`openMode`、`preferNewPane`、`revealIfOpened` 传给新建 Tab 调用。
- **Rationale**: 与路径栏跳转和子文件夹在新 Tab 打开的行为一致，不引入第二套目录浏览入口；保留调用方放置位置满足分栏与替换场景。
- **Alternatives considered**:
  - 目录一律新建目录浏览 Tab：重复点击会产生重复 Tab。
  - 目录一律复用宿主原生 `files` Tab：原生文件树只能浏览当前工作区，不能显示工作区外或子目录根。

### Decision 4: 新模块放在侧栏能力增强主分包

- **Decision**: 新增 `packages/practical-tool-bundle/src/client/sidebar-file-tools/dir-resource-open.ts`，包含地址目标解析、打开计划与可逆包装器，并在 `index.tsx` 的 `mountSidebarRightFeatures` 内安装与清理；复用已存在的 `file-ops-api.ts`、`folder-open.ts`、`tab-title-and-close.tsx` 与共享别名分包。
- **Rationale**: 模块随 `client.sidebar-file-tools.js` 加载，不新增分包依赖与入口；依赖均已在主分包内或通过 `SFT_SHARED_ALIASES` 共享。
- **Alternatives considered**:
  - 放入 `dir-browser-tab.tsx` 按需分包：目录浏览器懒加载，拦截代码必须在侧栏服务就绪时立即安装。
  - 放入 `markdown-link.ts`：只覆盖侧栏 Markdown 链接，漏掉对话区链接。

### Decision 5: 单元测试注入解析结果与假侧栏，真机覆盖真实点击

- **Decision**: 新增 `packages/practical-tool-bundle/tests/client-sidebar-dir-resource.test.ts`，以注入的路径解析函数和假 `sidebarRight` 断言目录改道、工作区根目录、复用聚焦、文件回退、远程跳过、选项透传与卸载还原；在 `rdt/cases.md` 增加浏览器用例并在 `rdt/browser-test.ts` 发送目录路径 Markdown 链接实际点击验证。
- **Rationale**: 单测在 Node 中确定性覆盖全部分支；真实对话点击与侧栏 Tab 呈现由隔离真机测试验证。
- **Alternatives considered**:
  - 仅用 `fetch` 桩测试包装器：耦合 HTTP 细节且无法验证真实宿主 Tab 行为。

