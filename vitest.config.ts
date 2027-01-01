import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    clearMocks: true,
    restoreMocks: true,
    include: ['tests/**/*.test.ts', 'tests/**/*.test.mjs'],
    exclude: ['packages/**', 'worktrees/**', 'node_modules/**'],
  },
});
