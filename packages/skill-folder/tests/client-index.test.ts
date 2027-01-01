// 客户端入口注册测试：纯 Node 下验证字典注册、sidebar.footer.action 与 plugins.bundle.config 槽位元数据、导航与表单注入、卸载清理与降级边界。
import type { Context } from '@deepseek-ai/cordis';
import type { SettingsFormScope } from '@deepseek-ai/dsh-client-ui-primitives/client';
import { describe, expect, it } from 'vitest';

import type { SkillsPayload } from '../src/client/api.ts';
import {
  BUNDLE_KEY,
  type FolderFields,
  type FolderPageInjected,
  ROW_ID,
} from '../src/client/folder-form.ts';
import { en, NS, zh } from '../src/client/locales.ts';
import {
  openPluginConfig,
  registerClient,
  SIDEBAR_ACTION_ID,
  SIDEBAR_ACTION_ORDER,
  type SidebarActionInjected,
} from '../src/client/register.ts';
import { makeConfigFormScope } from './helpers.ts';

interface SlotRecord {
  options: Record<string, unknown>;
  component: unknown;
  disposed: boolean;
}

/** 构造最小前端 ctx 桩，支持按需省略服务或槽位声明并追踪注册与清理。 */
function makeClientCtx(options?: {
  services?: ReadonlySet<string>;
  declaredSlots?: ReadonlySet<string>;
  scope?: SettingsFormScope<FolderFields>;
}) {
  const services =
    options?.services ?? new Set(['locale', 'slots', 'configForms', 'pluginNavigation']);
  const declaredSlots =
    options?.declaredSlots ?? new Set(['plugins.bundle.config', 'sidebar.footer.action']);
  const dictionaries = new Map<string, Record<string, Record<string, string>>>();
  const effectDisposers: Array<() => void> = [];
  const slotInjectDisposers = new Map<string, Array<() => void>>();
  const slotRegistrations: SlotRecord[] = [];
  const requestedConfigFormIds: string[] = [];
  const openedBundles: string[] = [];

  const locale = {
    register: (namespace: string, maps: Record<string, Record<string, string>>) => {
      dictionaries.set(namespace, maps);
      return () => {
        dictionaries.delete(namespace);
      };
    },
  };

  const slots = {
    inject: (slotName: string, fn: () => (() => void) | undefined) => {
      if (!declaredSlots.has(slotName)) return () => {};
      const cleanup = fn();
      if (typeof cleanup === 'function') {
        const list = slotInjectDisposers.get(slotName) ?? [];
        list.push(cleanup);
        slotInjectDisposers.set(slotName, list);
      }
      return () => {
        if (typeof cleanup === 'function') cleanup();
      };
    },
    register: (regOptions: Record<string, unknown>, component: unknown) => {
      const record: SlotRecord = { options: regOptions, component, disposed: false };
      slotRegistrations.push(record);
      return () => {
        record.disposed = true;
      };
    },
  };

  const configForms = {
    get: (id: string) => {
      requestedConfigFormIds.push(id);
      return options?.scope;
    },
  };

  const pluginNavigation = {
    openBundle: (packageName: string) => {
      openedBundles.push(packageName);
    },
  };

  const ctx = {
    locale: services.has('locale') ? locale : undefined,
    slots: services.has('slots') ? slots : undefined,
    configForms: services.has('configForms') ? configForms : undefined,
    pluginNavigation: services.has('pluginNavigation') ? pluginNavigation : undefined,
    inject(deps: readonly string[], callback: (scoped: unknown) => void) {
      if (deps.every((dep) => services.has(dep))) {
        callback(ctx);
      }
    },
    effect(fn: () => unknown) {
      const cleanup = fn();
      if (typeof cleanup === 'function') effectDisposers.push(cleanup as () => void);
      return () => {
        if (typeof cleanup === 'function') (cleanup as () => void)();
      };
    },
  };

  return {
    ctx: ctx as unknown as Context,
    dictionaries,
    slotRegistrations,
    requestedConfigFormIds,
    openedBundles,
    collapseSlot(slotName: string) {
      for (const cleanup of slotInjectDisposers.get(slotName)?.splice(0) ?? []) cleanup();
    },
    disposeAll() {
      for (const list of slotInjectDisposers.values()) {
        for (const cleanup of list.splice(0)) cleanup();
      }
      for (const cleanup of effectDisposers.splice(0).reverse()) cleanup();
    },
  };
}

const dummyPage = function DummyPage() {
  return null;
};
const dummySidebarAction = function DummySidebarAction() {
  return null;
};
const dummyLoadSkills = async (): Promise<SkillsPayload> => ({ complete: true, skills: [] });

const initialValue: FolderFields = {
  folders: [{ name: 'lark', description: '飞书', skills: ['lark-doc'] }],
  defaultLimit: 5,
  descriptionMaxLength: 320,
  alwaysGroup: false,
};

describe('openPluginConfig', () => {
  it('以本插件包名调用 pluginNavigation.openBundle，重复调用保持幂等', () => {
    const harness = makeClientCtx();
    openPluginConfig(harness.ctx);
    openPluginConfig(harness.ctx);
    expect(harness.openedBundles).toEqual([BUNDLE_KEY, BUNDLE_KEY]);
  });
});

describe('registerClient', () => {
  it('注册双语字典、sidebar.footer.action 与 plugins.bundle.config 槽位，不向其他配置槽位注册多余入口', () => {
    const fakeScope = makeConfigFormScope<FolderFields>({ value: initialValue });
    const harness = makeClientCtx({
      scope: fakeScope.scope,
      declaredSlots: new Set([
        'sidebar.footer.action',
        'plugins.bundle.config',
        'plugins.row.config',
        'settings.section',
        'settings.section.icon',
      ]),
    });

    registerClient(harness.ctx, {
      FolderPage: dummyPage,
      SidebarAction: dummySidebarAction,
      loadSkills: dummyLoadSkills,
    });

    expect(harness.dictionaries.has(NS)).toBe(true);
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
    expect(zh['sidebar.shortcut'].trim().length).toBeGreaterThan(0);
    expect(en['sidebar.shortcut'].trim().length).toBeGreaterThan(0);
    expect(harness.slotRegistrations).toHaveLength(2);

    const sidebar = harness.slotRegistrations.find(
      (entry) => entry.options['name'] === 'sidebar.footer.action',
    );
    if (sidebar === undefined) throw new Error('expected sidebar.footer.action registration');
    expect(sidebar.options['id']).toBe(SIDEBAR_ACTION_ID);
    expect(sidebar.options['order']).toBe(SIDEBAR_ACTION_ORDER);
    expect(sidebar.options['locale']).toBe(NS);
    expect(sidebar.component).toBe(dummySidebarAction);

    const sidebarInjected = (sidebar.options['inject'] as () => SidebarActionInjected)();
    sidebarInjected.openConfig();
    expect(harness.openedBundles).toEqual([BUNDLE_KEY]);

    const bundle = harness.slotRegistrations.find(
      (entry) => entry.options['name'] === 'plugins.bundle.config',
    );
    expect(bundle?.options['key']).toBe(BUNDLE_KEY);
    expect(bundle?.options['locale']).toBe(NS);
    expect(bundle?.component).toBe(dummyPage);
    expect(harness.requestedConfigFormIds).toEqual([ROW_ID]);
  });

  it('侧栏快捷按钮声明稳定排序值与专属标识，与配置页及其他同槽位插件互不冲突', () => {
    const fakeScope = makeConfigFormScope<FolderFields>({ value: initialValue });
    const harness = makeClientCtx({ scope: fakeScope.scope });

    // 模拟同槽位已存在 better-mcp（order: 52）等其他插件注册项
    harness.slotRegistrations.push({
      options: { name: 'sidebar.footer.action', id: 'better-mcp', order: 52 },
      component: () => null,
      disposed: false,
    });

    registerClient(harness.ctx, {
      FolderPage: dummyPage,
      SidebarAction: dummySidebarAction,
      loadSkills: dummyLoadSkills,
    });

    const footerEntries = harness.slotRegistrations
      .filter((entry) => entry.options['name'] === 'sidebar.footer.action')
      .sort((a, b) => Number(a.options['order']) - Number(b.options['order']));

    expect(footerEntries.map((entry) => entry.options['id'])).toEqual([
      'better-mcp',
      SIDEBAR_ACTION_ID,
    ]);
    expect(SIDEBAR_ACTION_ORDER).toBe(53);
  });

  it('注入面绑定宿主表单，支持草稿编辑、丢弃与保存同步', async () => {
    const fakeScope = makeConfigFormScope<FolderFields>({ value: initialValue });
    const harness = makeClientCtx({ scope: fakeScope.scope });

    registerClient(harness.ctx, {
      FolderPage: dummyPage,
      SidebarAction: dummySidebarAction,
      loadSkills: dummyLoadSkills,
    });

    expect(fakeScope.subscriberCount()).toBe(1);
    const bundle = harness.slotRegistrations.find(
      (entry) => entry.options['name'] === 'plugins.bundle.config',
    );
    if (bundle === undefined) throw new Error('expected plugins.bundle.config registration');
    const injected = (
      bundle.options['inject'] as () => FolderPageInjected & {
        loadSkills: typeof dummyLoadSkills;
      }
    )();

    expect(injected.loadSkills).toBe(dummyLoadSkills);
    injected.addFolder('temp');
    expect(injected.hooks.configForm.getSnapshot().dirty).toBe(true);
    injected.discard();
    expect(injected.hooks.configForm.getSnapshot().dirty).toBe(false);

    injected.edit('defaultLimit', '12');
    await injected.save();
    expect(fakeScope.writes).toHaveLength(1);
    fakeScope.publish({
      value: { ...initialValue, defaultLimit: 12 },
      revision: 2,
    });
    expect(injected.hooks.configForm.getSnapshot().defaultLimit.text).toBe('12');
  });

  it('槽位折叠或插件卸载时注销注册项、移除字典并释放表单订阅', () => {
    const fakeScope = makeConfigFormScope<FolderFields>({ value: initialValue });
    const harness = makeClientCtx({ scope: fakeScope.scope });

    registerClient(harness.ctx, {
      FolderPage: dummyPage,
      SidebarAction: dummySidebarAction,
      loadSkills: dummyLoadSkills,
    });

    expect(fakeScope.subscriberCount()).toBe(1);
    const sidebar = harness.slotRegistrations.find(
      (entry) => entry.options['name'] === 'sidebar.footer.action',
    );
    const bundle = harness.slotRegistrations.find(
      (entry) => entry.options['name'] === 'plugins.bundle.config',
    );

    harness.collapseSlot('sidebar.footer.action');
    expect(sidebar?.disposed).toBe(true);
    expect(bundle?.disposed).toBe(false);
    expect(fakeScope.subscriberCount()).toBe(1);

    harness.collapseSlot('plugins.bundle.config');
    expect(fakeScope.subscriberCount()).toBe(0);
    expect(bundle?.disposed).toBe(true);

    harness.disposeAll();
    expect(harness.dictionaries.size).toBe(0);
  });

  it('宿主缺少槽位或服务时按功能独立降级且不抛错', () => {
    const fakeScope = makeConfigFormScope<FolderFields>({ value: initialValue });

    const withoutDeclaredSlots = makeClientCtx({
      scope: fakeScope.scope,
      declaredSlots: new Set(['plugins.row.config', 'settings.section']),
    });
    registerClient(withoutDeclaredSlots.ctx, {
      FolderPage: dummyPage,
      SidebarAction: dummySidebarAction,
      loadSkills: dummyLoadSkills,
    });
    expect(withoutDeclaredSlots.slotRegistrations).toHaveLength(0);
    expect(fakeScope.subscriberCount()).toBe(0);

    const withoutPluginNavigation = makeClientCtx({
      scope: fakeScope.scope,
      services: new Set(['locale', 'slots', 'configForms']),
    });
    registerClient(withoutPluginNavigation.ctx, {
      FolderPage: dummyPage,
      SidebarAction: dummySidebarAction,
      loadSkills: dummyLoadSkills,
    });
    expect(withoutPluginNavigation.slotRegistrations.map((entry) => entry.options['name'])).toEqual(
      ['plugins.bundle.config'],
    );

    const withoutSidebarSlot = makeClientCtx({
      scope: fakeScope.scope,
      declaredSlots: new Set(['plugins.bundle.config']),
    });
    registerClient(withoutSidebarSlot.ctx, {
      FolderPage: dummyPage,
      SidebarAction: dummySidebarAction,
      loadSkills: dummyLoadSkills,
    });
    expect(withoutSidebarSlot.slotRegistrations.map((entry) => entry.options['name'])).toEqual([
      'plugins.bundle.config',
    ]);

    const onlySidebarService = makeClientCtx({
      services: new Set(['locale', 'slots', 'pluginNavigation']),
    });
    registerClient(onlySidebarService.ctx, {
      FolderPage: dummyPage,
      SidebarAction: dummySidebarAction,
      loadSkills: dummyLoadSkills,
    });
    expect(onlySidebarService.slotRegistrations.map((entry) => entry.options['name'])).toEqual([
      'sidebar.footer.action',
    ]);

    const onlyLocale = makeClientCtx({
      services: new Set(['locale']),
    });
    registerClient(onlyLocale.ctx, {
      FolderPage: dummyPage,
      SidebarAction: dummySidebarAction,
      loadSkills: dummyLoadSkills,
    });
    expect(onlyLocale.dictionaries.has(NS)).toBe(true);
    expect(onlyLocale.slotRegistrations).toHaveLength(0);
  });
});
