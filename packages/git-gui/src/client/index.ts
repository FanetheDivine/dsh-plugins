// 浏览器插件入口：导出 apply，在宿主 locale 服务就绪时注册中英双语字典。
import type { Context } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-client-locale/client';

import { en, NS, zh } from './locales.ts';

/** 插件在前端启用时调用：按需等待 locale 服务并注册中英文字典。 */
export function apply(ctx: Context): void {
  ctx.inject(['locale'], (scoped) => {
    scoped.effect(() => scoped.locale.register(NS, { zh, en }), 'dsh-plugin-git-gui: dictionaries');
  });
}
