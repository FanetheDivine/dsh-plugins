# Changelog

## Unreleased

- 修复「更好的 grep & glob」在显式指定 `path` 时的祖先忽略继承与符号链接目录搜索：当 `grep` 显式指向被祖先 `.gitignore`/`.ignore`/`.rgignore`/`.git/info/exclude` 排除或跨仓库软链的目录时自动屏蔽外层祖先忽略文件并保留目录自身忽略文件；当 `glob` 与 `grep` 显式传入目录 `path` 时自动搜索目录内有效的符号链接/联接点子目录（覆盖 pnpm `node_modules`、`@scope` 目录及任意同构软链目录），并防护循环软链、悬空软链、内部互链重复膨胀与命令行长度上限。
