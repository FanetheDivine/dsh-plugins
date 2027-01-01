/**
 * 浏览器端槽位注册编排（零 UI 组件运行时依赖）：注册双语字典、侧边栏底部
 * `sidebar.footer.action` 快捷按钮与插件详情「设置」标签页 `plugins.bundle.config`
 * 配置面板，并在槽位卸载时释放配置表单订阅。
 * 导出 SIDEBAR_ACTION_ID、SIDEBAR_ACTION_ORDER、openPluginConfig、ClientComponents 与 registerClient。
 */
import type { Context } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-client-locale/client';
// Type-only：拉取 plugins.bundle.config 槽位声明与 ctx.pluginNavigation 服务。
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client';
// Type-only：拉取 ctx.slots 服务。
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client';
// Type-only：拉取 ctx.configForms 服务。
import type {} from '@deepseek-ai/dsh-client-ui-settings/client';
// Type-only：拉取 sidebar.footer.action 槽位声明。
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client';
import type {
  InjectFace,
  PropsLocale,
  PropsRuntime,
} from '@deepseek-ai/dsh-client-ui-slots/client';
import type { ReactNode } from 'react';

import type { SkillsPayload } from './api.ts';
import {
  BUNDLE_KEY,
  type FolderFields,
  FolderForm,
  type FolderPageInjected,
  ROW_ID,
} from './folder-form.ts';
import { en, NS, zh } from './locales.ts';

/** 侧边栏底部快捷动作 id。 */
export const SIDEBAR_ACTION_ID = 'skill-folder';

/** 侧边栏底部快捷动作排序值，紧邻 better-mcp（52）。 */
export const SIDEBAR_ACTION_ORDER = 53;

/** 侧边栏快捷按钮注入值：打开本插件配置页回调。 */
export interface SidebarActionInjected {
  /** 打开本插件详情「设置」标签页。 */
  openConfig: () => void;
}

/** 侧边栏快捷按钮组件 props：槽位运行时状态、字典与注入面。 */
export type SidebarActionProps = PropsRuntime<'sidebar.footer.action'> &
  PropsLocale<typeof NS> &
  InjectFace<SidebarActionInjected>;

/** 配置页注入值：表单动作加技能列表读取。 */
export interface FolderPageInjectedWithLoader extends FolderPageInjected {
  /** 读取全局技能列表。 */
  loadSkills: (signal?: AbortSignal) => Promise<SkillsPayload>;
}

/** 配置表单主体 props：字典与注入面。 */
export type FolderConfigBodyProps = PropsLocale<typeof NS> &
  InjectFace<FolderPageInjectedWithLoader>;

/** 配置页组件 props：组合包配置页运行时值、字典与注入面。 */
export type FolderPageProps = PropsRuntime<'plugins.bundle.config'> & FolderConfigBodyProps;

/** 客户端槽位注册所需的视图组件与数据读取器。 */
export interface ClientComponents {
  /** 插件详情「设置」标签页配置面板组件。 */
  FolderPage: (props: FolderPageProps) => ReactNode;
  /** 侧边栏底部快捷按钮组件。 */
  SidebarAction: (props: SidebarActionProps) => ReactNode;
  /** 全局技能列表读取器。 */
  loadSkills: (signal?: AbortSignal) => Promise<SkillsPayload>;
}

/** 打开本插件组合包详情页的「设置」标签页。 */
export function openPluginConfig(ctx: Context): void {
  ctx.pluginNavigation.openBundle(BUNDLE_KEY);
}

/**
 * 向宿主客户端注册字典、`sidebar.footer.action` 快捷按钮与 `plugins.bundle.config` 配置面板。
 * 表单实例跟随槽位声明生命周期创建与销毁，避免卸载后残留订阅。
 */
export function registerClient(ctx: Context, components: ClientComponents): void {
  ctx.inject(['locale'], (scoped) => {
    scoped.effect(() => scoped.locale.register(NS, { zh, en }), 'skill-folder: dictionaries');
  });

  ctx.inject(['slots', 'locale', 'pluginNavigation'], (scoped) => {
    scoped.slots.inject('sidebar.footer.action', () =>
      scoped.slots.register(
        {
          name: 'sidebar.footer.action',
          id: SIDEBAR_ACTION_ID,
          order: SIDEBAR_ACTION_ORDER,
          locale: NS,
          inject: () => ({ openConfig: () => openPluginConfig(scoped) }),
        },
        components.SidebarAction,
      ),
    );
  });

  ctx.inject(['slots', 'locale', 'configForms'], (scoped) => {
    scoped.slots.inject('plugins.bundle.config', () => {
      const form = new FolderForm(scoped.configForms.get<FolderFields>(ROW_ID));
      const disposeSlot = scoped.slots.register(
        {
          name: 'plugins.bundle.config',
          key: BUNDLE_KEY,
          locale: NS,
          inject: () => ({ ...form.inject(), loadSkills: components.loadSkills }),
        },
        components.FolderPage,
      );
      return () => {
        disposeSlot();
        form.dispose();
      };
    });
  });
}
