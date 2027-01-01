/**
 * 浏览器入口：注册中英文字典、侧边栏底部快捷按钮与插件详情「设置」标签页中的技能文件夹配置面板。
 * 导出 apply。
 */
import type { Context } from '@deepseek-ai/cordis';

import { fetchSkills } from './api.ts';
import { FolderPage } from './folder-page.tsx';
import { registerClient } from './register.ts';
import { SidebarAction } from './sidebar-action.tsx';

/**
 * 插件在前端启用时调用。
 * 每个功能用 `ctx.inject` 只等待自己用到的服务：服务缺失时该功能不加载，就绪后加载，撤掉后卸载。
 */
export function apply(ctx: Context): void {
  registerClient(ctx, {
    FolderPage,
    SidebarAction,
    loadSkills: fetchSkills,
  });
}
