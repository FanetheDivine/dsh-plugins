// 宿主插件入口：导出宿主约定的 name、inject、Config 与 apply，提供最小可装载的插件骨架。
import type { Context } from '@deepseek-ai/cordis';
import Schema from '@deepseek-ai/schemastery';

import { PLUGIN_NAME } from './constants.ts';

/** 插件名，与 cordis.patch.yml 的 id 一致。 */
export const name = PLUGIN_NAME;

/** 需要宿主注入的服务清单。 */
export const inject: readonly string[] = [];

/** 插件配置 schema。 */
export const Config = Schema.object({});

/** 插件启用时调用：记录激活日志，不注册多余工具或副作用。 */
export function apply(ctx: Context): void {
  ctx.logger.info(`[${PLUGIN_NAME}] activated`);
}
