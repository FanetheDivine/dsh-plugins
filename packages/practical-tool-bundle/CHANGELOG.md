# dsh-plugin-practical-tool-bundle

## 2.1.1

### Patch Changes

- d4efefb: 继续会话后自动滚动到对话底部
- 88ea1c7: 统一侧栏图标为立即显示的宿主 Tooltip，并移除原生 title 提示

## 2.1.0

### Minor Changes

- 63ec617: 体验优化新增「更宽的右栏」开关：右侧栏浮在对话区之上不再挤压对话区，可拖动左边缘调整宽度且不覆盖左侧栏；「侧栏能力增强」更名为「右栏能力增强」
- 9b59f8a: 有消息会话空闲时将发送按钮变为继续按钮，文本输出后发送 continue 继续会话

### Patch Changes

- 5f78f04: 简洁模式系统提示词末尾引用段落更名为 Resource references，并按总纲、本地文件与完整协议 HTTP/HTTPS URL 三段式规范资源引用格式
- d0228a4: 点击目录路径链接时在侧栏打开目录浏览

## 2.0.47

### Patch Changes

- 5aea66d: 升级适配 @deepseek-ai/dsh@0.4.1-alpha.2 与配套 Cordis 依赖，迁移子插件等待调用至 fiber.settle() 并对齐浏览器平台模块表；修复「更好的 grep & glob」在显式指定 path 时的祖先忽略继承与符号链接目录搜索。
