// 侧栏目录文件资源打开重定向测试：地址目标解析、目录打开计划与宿主回退路径。
import { describe, expect, it, vi } from 'vitest';

import {
  buildOpenPlacement,
  createDirectoryOpenPlan,
  type DirResourceSidebarRight,
  installDirectoryResourceRedirect,
  parseLocalFileResourceTarget,
  type ResolvedPath,
} from '../src/client/sidebar-file-tools/dir-resource-open.ts';

/** 等待包装器内部异步目录判定完成。 */
async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 6; index += 1) {
    await Promise.resolve();
  }
}

/** 构造可注入路径解析结果与已打开 Tab 的假侧栏服务。 */
function makeFakeSidebar(
  options: {
    readonly mountedSessionId?: string;
    readonly initialTabs?: ReadonlyArray<{
      readonly id: string;
      readonly kind: string;
      readonly contentId: string;
      readonly title: string;
      readonly params?: Record<string, unknown>;
    }>;
  } = {},
) {
  const tabs: Array<{
    id: string;
    kind: string;
    contentId: string;
    title: string;
    params?: Record<string, unknown>;
  }> = [...(options.initialTabs ?? [])];
  const openTabIn = vi.fn(
    (
      _sessionId: string,
      kind: string,
      tabOptions?: { readonly params?: Record<string, unknown> },
    ) => {
      if (kind === 'dsh-sft-dir-browser') {
        tabs.push({
          id: `tab-${tabs.length + 1}`,
          kind,
          contentId: '',
          title: '',
          ...(tabOptions?.params === undefined ? {} : { params: tabOptions.params }),
        });
      }
    },
  );
  const openTab = vi.fn();
  const focus = vi.fn();
  const openResource = vi.fn();
  const openResourceIn = vi.fn();
  const sidebar: DirResourceSidebarRight = {
    mounted: { getSnapshot: () => options.mountedSessionId },
    tabsIn: () => tabs,
    openResource,
    openResourceIn,
    openTab,
    openTabIn,
    focus,
  };
  return { sidebar, openResource, openResourceIn, openTab, openTabIn, focus, tabs };
}

/** 构造注入的目录解析结果函数。 */
function fixedResolver(resolved: ResolvedPath | undefined) {
  return vi.fn(async () => resolved);
}

describe('parseLocalFileResourceTarget 地址目标解析', () => {
  it('解析本地 session 与 absolute 文件资源地址', () => {
    expect(
      parseLocalFileResourceTarget('dsh-resource://file/session/s1/src/app.ts', 'mounted'),
    ).toEqual({
      sessionId: 's1',
      path: 'src/app.ts',
      remote: false,
    });
    expect(parseLocalFileResourceTarget('dsh-resource://file/absolute/D:/repo/docs', 's1')).toEqual(
      {
        sessionId: 's1',
        path: 'D:/repo/docs',
        remote: false,
      },
    );
  });

  it('跳过非文件资源与非法编码地址并标记远程 host 目标', () => {
    expect(parseLocalFileResourceTarget('https://example.com/a', 's1')).toBeUndefined();
    expect(
      parseLocalFileResourceTarget('dsh-resource://file/session/%E0%A4%A/a', 's1'),
    ).toBeUndefined();
    expect(
      parseLocalFileResourceTarget('dsh-resource://file/session/s1/src?host=remote-1', 's1'),
    ).toEqual({
      sessionId: 's1',
      path: 'src',
      remote: true,
    });
  });

  it('absolute 地址无回退会话时 sessionId 为 undefined', () => {
    expect(
      parseLocalFileResourceTarget('dsh-resource://file/absolute//server/share', undefined),
    ).toEqual({
      sessionId: undefined,
      path: '//server/share',
      remote: false,
    });
  });
});

describe('目录打开计划与侧栏重定向', () => {
  it('工作区根目录生成原生 files Tab 计划，其他目录生成目录浏览计划并透传放置选项', () => {
    const options = {
      destination: 'float' as const,
      paneId: 'pane-2',
      replaceTab: 'tab-old',
      openMode: 'background',
      preferNewPane: true,
      revealIfOpened: false,
    };
    expect(buildOpenPlacement(options)).toEqual(options);
    expect(buildOpenPlacement({})).toEqual({});
    expect(
      createDirectoryOpenPlan(
        { absolutePath: 'D:/Repo', kind: 'directory', workspaceRoot: 'D:/repo' },
        options,
      ),
    ).toEqual({
      kind: 'files',
      placement: options,
    });
    expect(
      createDirectoryOpenPlan(
        { absolutePath: 'D:/Repo/docs', kind: 'directory', workspaceRoot: 'D:/repo' },
        options,
      ),
    ).toEqual({
      kind: 'dsh-sft-dir-browser',
      params: { dir: 'D:/Repo/docs' },
      placement: options,
    });
  });

  it('openResource 指向普通目录时打开目录浏览 Tab 而不调用宿主原方法', async () => {
    const fake = makeFakeSidebar({ mountedSessionId: 's1' });
    const resolvePath = fixedResolver({
      absolutePath: 'D:/Repo/docs',
      kind: 'directory',
      workspaceRoot: 'D:/repo',
    });
    const dispose = installDirectoryResourceRedirect(fake.sidebar, { resolvePath });

    fake.sidebar.openResource?.('dsh-resource://file/session/s1/D:/Repo/docs', {
      paneId: 'pane-2',
      revealIfOpened: false,
    });
    await flushMicrotasks();

    expect(resolvePath).toHaveBeenCalledWith('s1', 'D:/Repo/docs');
    expect(fake.openResource).not.toHaveBeenCalled();
    expect(fake.openTabIn).toHaveBeenCalledWith('s1', 'dsh-sft-dir-browser', {
      paneId: 'pane-2',
      revealIfOpened: false,
      params: { dir: 'D:/Repo/docs' },
    });
    dispose();
  });

  it('openResourceIn 指向工作区根目录时打开原生 files Tab 且不携带目录参数', async () => {
    const fake = makeFakeSidebar();
    const resolvePath = fixedResolver({
      absolutePath: 'D:/Repo',
      kind: 'directory',
      workspaceRoot: 'D:/repo',
    });
    const dispose = installDirectoryResourceRedirect(fake.sidebar, { resolvePath });

    fake.sidebar.openResourceIn?.('s2', 'dsh-resource://file/absolute/D:/Repo', {
      destination: 'sidebar',
      paneId: 'pane-1',
    });
    await flushMicrotasks();

    expect(resolvePath).toHaveBeenCalledWith('s2', 'D:/Repo');
    expect(fake.openResourceIn).not.toHaveBeenCalled();
    expect(fake.openTabIn).toHaveBeenCalledWith('s2', 'files', {
      destination: 'sidebar',
      paneId: 'pane-1',
    });
    dispose();
  });

  it('同目录已有目录浏览 Tab 时只聚焦已有 Tab 且重复点击不新建重复 Tab', async () => {
    const fake = makeFakeSidebar({
      mountedSessionId: 's1',
      initialTabs: [
        {
          id: 'dir-1',
          kind: 'dsh-sft-dir-browser',
          contentId: '',
          title: 'docs',
          params: { dir: 'D:/Repo/docs' },
        },
      ],
    });
    const resolvePath = fixedResolver({
      absolutePath: 'D:/Repo/docs',
      kind: 'directory',
      workspaceRoot: 'D:/repo',
    });
    const dispose = installDirectoryResourceRedirect(fake.sidebar, { resolvePath });

    fake.sidebar.openResource?.('dsh-resource://file/session/s1/D:/Repo/docs');
    await flushMicrotasks();
    expect(fake.focus).toHaveBeenCalledWith('dir-1', { reveal: true });
    expect(fake.openTabIn).not.toHaveBeenCalled();

    fake.tabs.length = 0;
    fake.sidebar.openResource?.('dsh-resource://file/session/s1/D:/Repo/docs');
    await flushMicrotasks();
    fake.sidebar.openResource?.('dsh-resource://file/session/s1/D:/Repo/docs');
    await flushMicrotasks();
    expect(fake.openTabIn).toHaveBeenCalledTimes(1);
    expect(fake.focus).toHaveBeenCalledWith('tab-1', { reveal: true });
    dispose();
  });
});

describe('文件与非目录目标回退与卸载还原', () => {
  it('非文件资源地址同步交给宿主原方法且不触发目录解析', () => {
    const fake = makeFakeSidebar({ mountedSessionId: 's1' });
    const resolvePath = fixedResolver({
      absolutePath: 'D:/Repo/docs',
      kind: 'directory',
      workspaceRoot: 'D:/repo',
    });
    const dispose = installDirectoryResourceRedirect(fake.sidebar, { resolvePath });
    const options = { revealIfOpened: true };

    fake.sidebar.openResource?.('https://example.com/docs', options);

    expect(fake.openResource).toHaveBeenCalledWith('https://example.com/docs', options);
    expect(resolvePath).not.toHaveBeenCalled();
    dispose();
  });

  it('解析为文件时异步交回宿主原方法并保留原参数', async () => {
    const fake = makeFakeSidebar({ mountedSessionId: 's1' });
    const resolvePath = fixedResolver({
      absolutePath: 'D:/Repo/README.md',
      kind: 'file',
      workspaceRoot: 'D:/repo',
    });
    const dispose = installDirectoryResourceRedirect(fake.sidebar, { resolvePath });
    const options = { params: { line: 12 }, revealIfOpened: true };
    const address = 'dsh-resource://file/session/s1/D:/Repo/README.md';

    fake.sidebar.openResource?.(address, options);
    await flushMicrotasks();

    expect(resolvePath).toHaveBeenCalledWith('s1', 'D:/Repo/README.md');
    expect(fake.openResource).toHaveBeenCalledWith(address, options);
    expect(fake.openTabIn).not.toHaveBeenCalled();
    dispose();
  });

  it('路径解析抛错时回退宿主原方法且不产生未处理异常', async () => {
    const fake = makeFakeSidebar();
    const resolvePath = vi.fn(async (): Promise<ResolvedPath | undefined> => {
      throw new Error('resolve failed');
    });
    const dispose = installDirectoryResourceRedirect(fake.sidebar, { resolvePath });
    const address = 'dsh-resource://file/absolute/D:/Repo/README.md';
    const options = { paneId: 'pane-1' };

    fake.sidebar.openResourceIn?.('s1', address, options);
    await flushMicrotasks();

    expect(fake.openResourceIn).toHaveBeenCalledWith('s1', address, options);
    expect(fake.openTabIn).not.toHaveBeenCalled();
    dispose();
  });

  it('远程 host 地址跳过目录解析并同步交给宿主原方法', () => {
    const fake = makeFakeSidebar({ mountedSessionId: 's1' });
    const resolvePath = fixedResolver({
      absolutePath: 'D:/Repo/docs',
      kind: 'directory',
      workspaceRoot: 'D:/repo',
    });
    const dispose = installDirectoryResourceRedirect(fake.sidebar, { resolvePath });
    const address = 'dsh-resource://file/session/s1/D:/Repo/docs?host=remote-1';

    fake.sidebar.openResource?.(address);

    expect(fake.openResource).toHaveBeenCalledWith(address, undefined);
    expect(resolvePath).not.toHaveBeenCalled();
    dispose();
  });

  it('宿主原方法异步抛错不产生未处理异常', async () => {
    const fake = makeFakeSidebar({ mountedSessionId: 's1' });
    const resolvePath = fixedResolver({
      absolutePath: 'D:/Repo/README.md',
      kind: 'file',
      workspaceRoot: 'D:/repo',
    });
    fake.openResource.mockImplementation(() => {
      throw new Error('host failed');
    });
    const dispose = installDirectoryResourceRedirect(fake.sidebar, { resolvePath });

    fake.sidebar.openResource?.('dsh-resource://file/session/s1/D:/Repo/README.md');
    await flushMicrotasks();

    expect(fake.openResource).toHaveBeenCalledTimes(1);
    dispose();
  });

  it('absolute 地址使用当前挂载会话作为回退会话', async () => {
    const fake = makeFakeSidebar({ mountedSessionId: 'mounted-1' });
    const resolvePath = fixedResolver({
      absolutePath: 'D:/Repo/docs',
      kind: 'directory',
      workspaceRoot: 'D:/repo',
    });
    const dispose = installDirectoryResourceRedirect(fake.sidebar, { resolvePath });

    fake.sidebar.openResource?.('dsh-resource://file/absolute/D:/Repo/docs');
    await flushMicrotasks();

    expect(resolvePath).toHaveBeenCalledWith('mounted-1', 'D:/Repo/docs');
    expect(fake.openTabIn).toHaveBeenCalledWith('mounted-1', 'dsh-sft-dir-browser', {
      params: { dir: 'D:/Repo/docs' },
    });
    dispose();
  });

  it('无 sidebarRight 或缺少待包装方法时安全返回，卸载后恢复原方法并直通', async () => {
    expect(installDirectoryResourceRedirect(undefined)).toBeTypeOf('function');
    const noMethodsDispose = installDirectoryResourceRedirect({});
    expect(() => noMethodsDispose()).not.toThrow();

    const fake = makeFakeSidebar({ mountedSessionId: 's1' });
    const originalOpenResource = fake.sidebar.openResource;
    const resolvePath = fixedResolver({
      absolutePath: 'D:/Repo/docs',
      kind: 'directory',
      workspaceRoot: 'D:/repo',
    });
    const dispose = installDirectoryResourceRedirect(fake.sidebar, { resolvePath });
    expect(fake.sidebar.openResource).not.toBe(originalOpenResource);

    dispose();
    dispose();
    expect(fake.sidebar.openResource).toBe(originalOpenResource);

    fake.sidebar.openResource?.('dsh-resource://file/session/s1/D:/Repo/docs');
    await flushMicrotasks();
    expect(fake.openResource).toHaveBeenCalledTimes(1);
    expect(resolvePath).not.toHaveBeenCalled();
  });

  it('原型上的宿主方法包装后卸载删除自有属性', () => {
    const originalOpenResource = vi.fn();
    const prototype = { openResource: originalOpenResource };
    const sidebar = Object.assign(Object.create(prototype), {
      mounted: { getSnapshot: () => 's1' },
    }) as DirResourceSidebarRight;
    const dispose = installDirectoryResourceRedirect(sidebar, {
      resolvePath: fixedResolver(undefined),
    });
    expect(Object.hasOwn(sidebar, 'openResource')).toBe(true);
    dispose();
    expect(Object.hasOwn(sidebar, 'openResource')).toBe(false);
    expect(sidebar.openResource).toBe(originalOpenResource);
  });
});
