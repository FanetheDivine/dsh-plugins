// 构建配置：产出宿主 ESM 入口 dist/index.mjs 与浏览器闭包工厂 dist/client.js，导出入口清单供产物新鲜度校验复用。
import { defineConfig } from 'tsdown';

/** 平台种子模块：宿主冻结模块表提供的浏览器模块，bundle 必须保持 external。 */
const PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  'cordis',
  'zod',
  '@tanstack/react-virtual',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
] as const;

/** 浏览器产物注册 id，必须与 package.json 的 name 一致。 */
const CLIENT_ID = 'dsh-plugin-git-gui';

/** 宿主入口清单：键名对应 `dist/<name>.mjs`，值为源码路径。 */
export const HOST_ENTRIES = {
  index: 'src/index.ts',
} as const satisfies Record<string, string>;

/** 全部浏览器构建产物文件名。 */
export const CLIENT_BUNDLE_FILES: readonly string[] = ['client.js'];

export default defineConfig([
  {
    name: 'dsh-plugin-git-gui/host',
    entry: { ...HOST_ENTRIES },
    outDir: 'dist',
    format: ['esm'],
    platform: 'node',
    target: 'es2024',
    tsconfig: './tsconfig.host.json',
    deps: {
      neverBundle: true,
      alwaysBundle: [],
    },
    fixedExtension: true,
    dts: false,
    clean: true,
  },
  {
    name: 'dsh-plugin-git-gui/client',
    entry: { client: 'src/client/index.ts' },
    outDir: 'dist',
    format: 'cjs',
    platform: 'browser',
    target: 'es2024',
    tsconfig: './tsconfig.client.json',
    dts: false,
    clean: false,
    deps: {
      neverBundle: [...PLATFORM_MODULES],
      alwaysBundle: (id: string) => !(PLATFORM_MODULES as readonly string[]).includes(id),
    },
    outputOptions: {
      entryFileNames: 'client.js',
      banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(CLIENT_ID)}, factory: (require) => {`,
      footer: 'return module.exports; } });',
      intro: 'var module = { exports: {} }; var exports = module.exports;',
    },
  },
]);
