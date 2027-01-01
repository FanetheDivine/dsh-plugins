// Vitest 测试配置：划分 code 源码单测与 dist 打包产物验证两个项目。
import { defineConfig } from 'vitest/config';

/** 读取 dist 的产物测试，由 build 末尾的 test:dist 执行。 */
const DIST_TESTS = ['tests/package-pack.test.ts'];

export default defineConfig({
  test: {
    environment: 'node',
    clearMocks: true,
    restoreMocks: true,
    exclude: ['worktrees/**', 'node_modules/**'],
    projects: [
      {
        extends: true,
        test: {
          name: 'code',
          include: ['tests/**/*.test.ts', 'tests/**/*.test.mjs'],
          exclude: [...DIST_TESTS, 'worktrees/**', 'node_modules/**'],
        },
      },
      {
        extends: true,
        test: {
          name: 'dist',
          include: DIST_TESTS,
        },
      },
    ],
  },
});
