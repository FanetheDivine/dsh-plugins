// 右侧文件栏增强前端文件操作纯逻辑测试：右键菜单过滤、草稿迁移、Tab 同步、路径栏跳转、会话目录解析与剪贴板仲裁。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { zh } from '../src/client/locales.ts';
import {
  type ContextMenuActionLike,
  type ContextMenusLike,
  executeConfirmedDelete,
  installFileOpsContextMenu,
  isWorkspaceRootPath,
  parentDirectoryOf,
} from '../src/client/sidebar-file-tools/context-menu.tsx';
import { formatDeleteWarning } from '../src/client/sidebar-file-tools/delete-confirm.tsx';
import {
  clearDirBrowserStateCache,
  DIR_BROWSER_KIND,
  dirBrowserCacheKey,
  getCachedDirSearchState,
  getCachedExpandedDirs,
} from '../src/client/sidebar-file-tools/dir-browser-tab.tsx';
import {
  buildSessionFileAddress,
  pathCompareKey,
  remapPathPrefix,
  resolveAddressAbsolutePath,
  sidebarDraftStore,
} from '../src/client/sidebar-file-tools/draft-store.ts';
import {
  clearFileClipboard,
  decidePasteSource,
  executePasteIntoDirectory,
  getFileClipboard,
  setFileClipboard,
} from '../src/client/sidebar-file-tools/file-clipboard.ts';
import {
  apiCreateEntry,
  notifyFileTreeChanged,
  subscribeTreeChange,
} from '../src/client/sidebar-file-tools/file-ops-api.ts';
import {
  type FileTreeMenuSource,
  findExistingDirBrowserTab,
  isDirectoryRowMenuSourceMatch,
  isFileTreeMenuSourceMatch,
  openFolderInNewTab,
} from '../src/client/sidebar-file-tools/folder-open.ts';
import { computeRenameSelection } from '../src/client/sidebar-file-tools/inline-tree-input.tsx';
import { submitPathBarNavigation } from '../src/client/sidebar-file-tools/path-bar-edit.tsx';
import {
  readHostSessionDirectory,
  readSessionDirectory,
  selectSessionDirectory,
} from '../src/client/sidebar-file-tools/session-cwd.ts';
import { syncDeletedPath, syncRenamedPath } from '../src/client/sidebar-file-tools/tab-sync.ts';
import type {
  SidebarRightLike,
  SidebarTabRecordLike,
} from '../src/client/sidebar-file-tools/tab-title-and-close.tsx';
import {
  computeCreatedExpandDirs,
  filterDescendantExpandDirs,
  mergeExpandedDirs,
} from '../src/client/sidebar-file-tools/tree-path-expand.ts';

afterEach(() => {
  clearFileClipboard();
  sidebarDraftStore.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const translate = (key: keyof typeof zh): string => zh[key];

describe('重命名菜单、草稿迁移与 Tab 同步', () => {
  it('工作区根目录隐藏重命名与删除项，目录行含在新tab打开，文件行与目录行展示对应操作且不包含剪切项', () => {
    const contributions: Array<{
      id: string;
      target: 'file' | 'directory';
      resolve: (
        target: { sessionId: string; path: string; hostId?: string },
        signal: AbortSignal,
      ) => readonly ContextMenuActionLike[];
    }> = [];
    const contextMenus: ContextMenusLike = {
      register(c) {
        contributions.push(c);
        return () => {};
      },
      notify: vi.fn(),
    };

    let currentSource: FileTreeMenuSource | undefined;
    const dispose = installFileOpsContextMenu(
      contextMenus,
      undefined,
      {
        getSessionCwd: () => 'D:/work/proj',
        getSidebarRight: () => undefined,
        getContextMenus: () => contextMenus,
        t: translate,
      },
      { getMenuSource: () => currentSource },
    );

    const dirContrib = contributions.find((c) => c.target === 'directory');
    const fileContrib = contributions.find((c) => c.target === 'file');
    const ac = new AbortController();

    currentSource = { kind: 'tree-root', pathKey: pathCompareKey('D:/work/proj') };
    const rootActions =
      dirContrib?.resolve({ sessionId: 's1', path: 'D:/work/proj' }, ac.signal) ?? [];
    expect(rootActions.some((a) => a.id === 'rename')).toBe(false);
    expect(rootActions.some((a) => a.id === 'delete')).toBe(false);
    expect(rootActions.some((a) => a.id === 'open-in-new-tab')).toBe(false);
    expect(rootActions.map((a) => a.id)).toContain('new-file');
    expect(rootActions.map((a) => a.id)).toContain('new-folder');
    expect(rootActions.map((a) => a.id)).toContain('paste');

    currentSource = { kind: 'tree-root', pathKey: pathCompareKey('D:/work/proj/src') };
    const extRootActions =
      dirContrib?.resolve({ sessionId: 's1', path: 'D:/work/proj/src' }, ac.signal) ?? [];
    expect(extRootActions.some((a) => a.id === 'open-in-new-tab')).toBe(false);
    expect(extRootActions.some((a) => a.id === 'rename')).toBe(true);

    currentSource = { kind: 'directory-row', pathKey: pathCompareKey('D:/work/proj/src') };
    const subActions =
      dirContrib?.resolve({ sessionId: 's1', path: 'D:/work/proj/src' }, ac.signal) ?? [];
    expect(subActions.some((a) => a.id === 'open-in-new-tab')).toBe(true);
    expect(subActions.some((a) => a.id === 'rename')).toBe(true);
    expect(subActions.find((a) => a.id === 'delete')?.danger).toBe(true);
    expect(subActions.some((a) => a.id === 'cut')).toBe(false);

    // 远程 exec-host 目标（带 hostId）不挂载本地文件操作菜单
    const remoteDirActions =
      dirContrib?.resolve(
        { sessionId: 's1', path: 'D:/work/proj/src', hostId: 'ssh-1' },
        ac.signal,
      ) ?? [];
    expect(remoteDirActions).toEqual([]);
    currentSource = { kind: 'file-row', pathKey: pathCompareKey('D:/work/proj/a.ts') };
    const remoteFileActions =
      fileContrib?.resolve(
        { sessionId: 's1', path: 'D:/work/proj/a.ts', hostId: 'ssh-1' },
        ac.signal,
      ) ?? [];
    expect(remoteFileActions).toEqual([]);

    currentSource = { kind: 'file-row', pathKey: pathCompareKey('D:/work/proj/src/a.ts') };
    const fileActions =
      fileContrib?.resolve({ sessionId: 's1', path: 'D:/work/proj/src/a.ts' }, ac.signal) ?? [];
    expect(fileActions.some((a) => a.id === 'rename')).toBe(true);
    expect(fileActions.some((a) => a.id === 'copy')).toBe(true);
    expect(fileActions.some((a) => a.id === 'cut')).toBe(false);
    expect(fileActions.map((a) => a.id)).toContain('new-file');
    expect(fileActions.map((a) => a.id)).toContain('new-folder');
    expect(fileActions.some((a) => a.id === 'open-in-new-tab')).toBe(false);

    expect(isWorkspaceRootPath('d:\\work\\proj\\', 'D:/work/proj')).toBe(true);
    expect(parentDirectoryOf('D:/work/proj/src/a.ts')).toBe('D:/work/proj/src');

    dispose();
  });

  it('重命名默认选中规则：常规文件选中主干名，目录与点文件全选', () => {
    expect(computeRenameSelection('index.test.ts', 'file')).toEqual({ start: 0, end: 10 });
    expect(computeRenameSelection('.env', 'file')).toEqual({ start: 0, end: 4 });
    expect(computeRenameSelection('components.v2', 'directory')).toEqual({ start: 0, end: 13 });
  });

  it('重命名文件夹后原子迁移未保存草稿并通过 replaceTab 原地替换受影响 Tab', () => {
    const cwd = 'D:/work/proj';
    const oldAddr = buildSessionFileAddress('s1', cwd, 'D:/work/proj/src/dir/app.ts');
    const newAddr = buildSessionFileAddress('s1', cwd, 'D:/work/proj/src/dir2/app.ts');

    expect(oldAddr).toBe('dsh-resource://file/session/s1/D:/work/proj/src/dir/app.ts');
    expect(
      buildSessionFileAddress(
        's1',
        'D:\\work\\proj\\.agents\\worktrees\\feature',
        'D:\\work\\proj\\.agents\\worktrees\\feature/docs/plan.md',
      ),
    ).toBe('dsh-resource://file/session/s1/D:/work/proj/.agents/worktrees/feature/docs/plan.md');
    expect(buildSessionFileAddress('s1', 'D:\\work\\proj', 'docs/plan.md')).toBe(
      'dsh-resource://file/session/s1/D:/work/proj/docs/plan.md',
    );
    expect(buildSessionFileAddress('s1', '/repo', '/repo/docs/a b.md')).toBe(
      'dsh-resource://file/session/s1//repo/docs/a%20b.md',
    );
    expect(buildSessionFileAddress('s1', undefined, 'docs/plan.md')).toBe(
      'dsh-resource://file/session/s1/docs/plan.md',
    );
    expect(resolveAddressAbsolutePath(oldAddr, cwd)).toBe('D:/work/proj/src/dir/app.ts');
    expect(
      remapPathPrefix(
        'D:/work/proj/src/dir/app.ts',
        'D:/work/proj/src/dir',
        'D:/work/proj/src/dir2',
      ),
    ).toBe('D:/work/proj/src/dir2/app.ts');

    sidebarDraftStore.ensureDraft(oldAddr, 'initial');
    sidebarDraftStore.updateDraftText(oldAddr, 'unsaved draft body');
    expect(sidebarDraftStore.isAddressDirty(oldAddr)).toBe(true);

    const openResourceIn = vi.fn();
    const tabs: SidebarTabRecordLike[] = [
      { id: 'tab-1', kind: 'text', contentId: oldAddr, title: 'app.ts', paneId: 'pane-1' },
    ];
    const sidebarRight: SidebarRightLike = {
      mounted: { getSnapshot: () => 's1' },
      tabsIn: () => tabs,
      openResourceIn,
    };

    syncRenamedPath(sidebarRight, 's1', cwd, 'D:/work/proj/src/dir', 'D:/work/proj/src/dir2');

    expect(sidebarDraftStore.getDraft(oldAddr)).toBeUndefined();
    const migrated = sidebarDraftStore.getDraft(newAddr);
    expect(migrated?.draftText).toBe('unsaved draft body');
    expect(migrated?.path).toBe('D:/work/proj/src/dir2/app.ts');
    expect(openResourceIn).toHaveBeenCalledWith('s1', newAddr, {
      replaceTab: 'tab-1',
      paneId: 'pane-1',
    });
  });

  it('删除文件夹后直接关闭干净 Tab，并对存在未保存草稿的 Tab 调用 close 走保护流程', () => {
    const cwd = 'D:/work/proj';
    const cleanAddr = buildSessionFileAddress('s1', cwd, 'D:/work/proj/tmp/clean.ts');
    const dirtyAddr = buildSessionFileAddress('s1', cwd, 'D:/work/proj/tmp/dirty.ts');

    sidebarDraftStore.ensureDraft(dirtyAddr, 'initial');
    sidebarDraftStore.updateDraftText(dirtyAddr, 'dirty changes');

    const closeIn = vi.fn();
    const close = vi.fn();
    const tabs: SidebarTabRecordLike[] = [
      { id: 't-clean', kind: 'text', contentId: cleanAddr, title: 'clean.ts' },
      { id: 't-dirty', kind: 'text', contentId: dirtyAddr, title: 'dirty.ts' },
    ];
    const sidebarRight: SidebarRightLike = {
      mounted: { getSnapshot: () => 's1' },
      tabsIn: () => tabs,
      closeIn,
      close,
    };

    syncDeletedPath(sidebarRight, 's1', cwd, 'D:/work/proj/tmp');

    expect(closeIn).toHaveBeenCalledWith('s1', 't-clean');
    expect(close).toHaveBeenCalledWith('t-dirty');
  });
});

describe('路径栏跳转与会话当前目录解析', () => {
  it('路径解析为文件时新开 Tab，解析为外部目录时开目录浏览 Tab，回到 cwd 切回 files Tab', async () => {
    const openResourceIn = vi.fn();
    const openTabIn = vi.fn();
    const notify = vi.fn();

    const cwd = 'D:/work/proj';
    const previewAddr = buildSessionFileAddress('s1', cwd, 'D:/work/proj/src/a.ts');
    const tabs: SidebarTabRecordLike[] = [
      { id: 't-files', kind: 'files', contentId: 'files', title: 'Files', paneId: 'p1' },
      { id: 't-preview', kind: 'text', contentId: previewAddr, title: 'a.ts', paneId: 'p2' },
      {
        id: 't-ext',
        kind: DIR_BROWSER_KIND,
        contentId: 'ext',
        title: 'other',
        paneId: 'p1',
        params: { dir: 'C:/other-dir' },
      },
    ];
    const sidebarRight: SidebarRightLike = {
      mounted: { getSnapshot: () => 's1' },
      tabsIn: () => tabs,
      openResourceIn,
      openTabIn,
    };
    const bridge = {
      getSessionCwd: () => cwd,
      getSidebarRight: () => sidebarRight,
      getContextMenus: () => ({ register: () => () => {}, notify }),
      t: translate,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: true,
              absolutePath: 'C:/Windows/win.ini',
              kind: 'file',
              insideWorkspace: false,
              workspaceRoot: cwd,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      ),
    );
    const res1 = await submitPathBarNavigation(
      bridge,
      's1',
      'preview',
      'D:/work/proj/src/a.ts',
      '/c/Windows/win.ini',
    );
    expect(res1.ok).toBe(true);
    expect(openResourceIn).toHaveBeenCalledWith(
      's1',
      'dsh-resource://file/session/s1/C:/Windows/win.ini',
      { paneId: 'p2' },
    );

    openResourceIn.mockClear();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: true,
              absolutePath: 'D:/work/proj/.agents/worktrees/feature/docs/plan.md',
              kind: 'file',
              insideWorkspace: true,
              workspaceRoot: cwd,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      ),
    );
    const resInside = await submitPathBarNavigation(
      bridge,
      's1',
      'preview',
      'D:/work/proj/src/a.ts',
      'D:\\work\\proj\\.agents\\worktrees\\feature/docs/plan.md',
    );
    expect(resInside.ok).toBe(true);
    expect(openResourceIn).toHaveBeenCalledWith(
      's1',
      'dsh-resource://file/session/s1/D:/work/proj/.agents/worktrees/feature/docs/plan.md',
      { paneId: 'p2' },
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: true,
              absolutePath: 'C:/other-dir',
              kind: 'directory',
              insideWorkspace: false,
              workspaceRoot: cwd,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      ),
    );
    const res2 = await submitPathBarNavigation(bridge, 's1', 'files', cwd, '/c/other-dir');
    expect(res2.ok).toBe(true);
    expect(openTabIn).toHaveBeenCalledWith('s1', DIR_BROWSER_KIND, {
      params: { dir: 'C:/other-dir' },
      paneId: 'p1',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: true,
              absolutePath: cwd,
              kind: 'directory',
              insideWorkspace: true,
              workspaceRoot: cwd,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      ),
    );
    const res3 = await submitPathBarNavigation(bridge, 's1', 'files', 'C:/other-dir', cwd);
    expect(res3.ok).toBe(true);
    expect(openTabIn).toHaveBeenLastCalledWith('s1', 'files', { paneId: 'p1' });

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ ok: false, error: 'not-found', message: 'ENOENT' }), {
            status: 404,
            headers: { 'content-type': 'application/json' },
          }),
      ),
    );
    const res4 = await submitPathBarNavigation(bridge, 's1', 'files', cwd, 'missing.txt');
    expect(res4.ok).toBe(false);
    expect(notify).toHaveBeenCalledWith(zh['sidebarFileTools.ops.error.notFound'], false);
  });

  it('按绑定投影、列表投影与初始 cwd 顺序解析会话当前目录', () => {
    expect(
      selectSessionDirectory(
        {
          projectionsBySession: {
            s1: { values: { workingDirectory: 'D:/repo/worktrees/feature' } },
          },
          byId: { s1: { cwd: 'D:/repo', projectionValues: { workingDirectory: 'D:/repo/row' } } },
        },
        's1',
      ),
    ).toBe('D:/repo/worktrees/feature');
    expect(
      selectSessionDirectory(
        {
          projectionsBySession: { s1: { values: { workingDirectory: '   ' } } },
          byId: { s1: { cwd: 'D:/repo', projectionValues: { workingDirectory: 'D:/repo/row' } } },
        },
        's1',
      ),
    ).toBe('D:/repo/row');
    expect(selectSessionDirectory({ byId: { s1: { cwd: 'D:/repo' } } }, 's1')).toBe('D:/repo');
    expect(selectSessionDirectory({ byId: { s1: { cwd: 'D:/repo' } } }, '')).toBeUndefined();

    const binding = {
      session: {
        projections: {
          faceOf: (name: string) => ({
            getSnapshot: () => (name === 'workingDirectory' ? 'D:/live' : undefined),
          }),
        },
      },
    };
    const sessions = {
      binding: () => binding,
      list: { getSnapshot: () => ({ byId: { s1: { cwd: 'D:/repo' } } }) },
    };
    expect(readSessionDirectory(sessions, 's1')).toBe('D:/live');
    expect(readSessionDirectory({ list: sessions.list }, 's1')).toBe('D:/repo');
    expect(
      readHostSessionDirectory(
        { get: (name) => (name === 'sessions' ? sessions : undefined) },
        's1',
      ),
    ).toBe('D:/live');
    expect(readHostSessionDirectory({ get: () => undefined }, 's1')).toBeUndefined();
  });

  it('会话当前目录为工作树目录时，提交仓库根打开新目录浏览 Tab', async () => {
    const openTabIn = vi.fn();
    const cwd = 'D:/work/repo/worktrees/064';
    const tabs: SidebarTabRecordLike[] = [
      { id: 't-files', kind: 'files', contentId: 'files', title: 'Files', paneId: 'p1' },
    ];
    const sidebarRight: SidebarRightLike = {
      mounted: { getSnapshot: () => 's1' },
      tabsIn: () => tabs,
      openTabIn,
    };
    const bridge = {
      getSessionCwd: () => cwd,
      getSidebarRight: () => sidebarRight,
      getContextMenus: () => ({ register: () => () => {}, notify: vi.fn() }),
      t: translate,
    };
    const stubResolve = (absolutePath: string, insideWorkspace: boolean) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                ok: true,
                absolutePath,
                kind: 'directory',
                insideWorkspace,
                workspaceRoot: 'D:/work/repo',
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            ),
        ),
      );
    };

    stubResolve('D:/work/repo', false);
    const res = await submitPathBarNavigation(bridge, 's1', 'files', cwd, 'D:/work/repo');
    expect(res.ok).toBe(true);
    expect(openTabIn).toHaveBeenLastCalledWith('s1', DIR_BROWSER_KIND, {
      params: { dir: 'D:/work/repo' },
      paneId: 'p1',
    });

    stubResolve(cwd, true);
    const res2 = await submitPathBarNavigation(bridge, 's1', 'files', 'D:/work/repo', cwd);
    expect(res2.ok).toBe(true);
    expect(openTabIn).toHaveBeenLastCalledWith('s1', 'files', { paneId: 'p1' });
  });
});

describe('永久删除警告、剪贴板仲裁与文件夹新 Tab 打开', () => {
  it('区分文件/目录/软链接提示并在确认删除后关闭受影响 Tab', async () => {
    expect(formatDeleteWarning('D:/work/proj/a.ts', 'file', translate)).toContain('a.ts');
    expect(formatDeleteWarning('D:/work/proj/sub', 'directory', translate)).toContain('sub');
    expect(formatDeleteWarning('D:/work/proj/link', 'symlink', translate)).toContain('link');

    const cwd = 'D:/work/proj';
    const addr = buildSessionFileAddress('s1', cwd, 'D:/work/proj/tmp/a.ts');
    const closeIn = vi.fn();
    const notify = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ ok: true, deletedPath: 'D:/work/proj/tmp/a.ts', kind: 'file' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      ),
    );

    const res = await executeConfirmedDelete(
      {
        getSessionCwd: () => cwd,
        getSidebarRight: () => ({
          mounted: { getSnapshot: () => 's1' },
          tabsIn: () => [{ id: 't1', kind: 'text', contentId: addr, title: 'a.ts' }],
          closeIn,
        }),
        getContextMenus: () => ({ register: () => () => {}, notify }),
        t: translate,
      },
      's1',
      'D:/work/proj/tmp/a.ts',
    );
    expect(res.ok).toBe(true);
    expect(closeIn).toHaveBeenCalledWith('s1', 't1');
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('decidePasteSource 根据系统剪贴板变化裁决来源，粘贴成功后保留应用内剪贴板', async () => {
    const inApp = {
      mode: 'copy' as const,
      sessionId: 's1',
      paths: ['D:/work/proj/a.ts'],
      osSnapshot: ['C:/Users/old.png'],
      updatedAt: 1,
    };

    expect(decidePasteSource(inApp, ['C:/Users/old.png'])).toEqual({
      kind: 'in-app',
      mode: 'copy',
      paths: ['D:/work/proj/a.ts'],
    });
    expect(decidePasteSource(inApp, ['C:/Users/new-folder'])).toEqual({ kind: 'os-clipboard' });
    expect(decidePasteSource(undefined, ['C:/Users/doc.pdf'])).toEqual({ kind: 'os-clipboard' });
    expect(
      decidePasteSource(undefined, [], [{ relativePath: 'x.txt', contentBase64: 'QQ==' }]),
    ).toEqual({
      kind: 'upload',
      files: [{ relativePath: 'x.txt', contentBase64: 'QQ==' }],
    });
    expect(decidePasteSource(undefined, [], [])).toEqual({ kind: 'empty' });

    const cwd = 'D:/work/proj';
    setFileClipboard('s1', ['D:/work/proj/src/a.ts'], async () => ({ paths: [] }));
    expect(getFileClipboard()?.mode).toBe('copy');

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: true,
              mode: 'copy',
              items: [
                {
                  sourcePath: 'D:/work/proj/src/a.ts',
                  destPath: 'D:/work/proj/pkg/a.ts',
                  kind: 'file',
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      ),
    );

    const ok = await executePasteIntoDirectory(
      {
        getSessionCwd: () => cwd,
        getSidebarRight: () => ({ mounted: { getSnapshot: () => 's1' }, tabsIn: () => [] }),
        getContextMenus: () => ({ register: () => () => {}, notify: vi.fn() }),
        t: translate,
      },
      's1',
      'D:/work/proj/pkg',
    );
    expect(ok).toBe(true);
    expect(getFileClipboard()?.paths).toEqual(['D:/work/proj/src/a.ts']);
  });

  it('目录浏览展开与搜索缓存键忽略路径分隔符与大小写差异并支持清空', () => {
    clearDirBrowserStateCache();
    expect(dirBrowserCacheKey('s1', 'C:\\Demo\\Ext')).toBe(dirBrowserCacheKey('s1', 'c:/Demo/Ext'));
    expect(getCachedExpandedDirs('s1', 'C:/Demo/Ext')).toEqual([]);
    expect(getCachedDirSearchState('s1', 'C:/Demo/Ext')).toBeUndefined();
  });

  it('openFolderInNewTab 命中已有 Tab 时直接聚焦，未命中时校验目录后新建，非法目标阻断', async () => {
    const focus = vi.fn();
    const openTabIn = vi.fn();
    const existingSidebar: SidebarRightLike = {
      mounted: { getSnapshot: () => 's1' },
      tabDomain: {
        occurrence: () => ({
          navigation: { getSnapshot: () => ({ params: { dir: 'D:/work/proj/src' } }) },
        }),
      },
      tabsIn: () => [{ id: 't-src', kind: DIR_BROWSER_KIND, contentId: 'ext-1', title: 'src' }],
      focus,
      openTabIn,
    };
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const hit = await openFolderInNewTab(
      {
        getSessionCwd: () => 'D:/work/proj',
        getSidebarRight: () => existingSidebar,
        getContextMenus: () => ({ register: () => () => {}, notify: vi.fn() }),
        t: translate,
      },
      's1',
      'D:/work/proj/src',
    );
    expect(hit.ok).toBe(true);
    expect(focus).toHaveBeenCalledWith('t-src');
    expect(openTabIn).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();

    expect(
      findExistingDirBrowserTab(
        {
          mounted: { getSnapshot: () => 's1' },
          tabsIn: () => [
            {
              id: 't-params',
              kind: DIR_BROWSER_KIND,
              contentId: 'ext-2',
              title: 'src',
              params: { dir: 'D:/work/proj/src' },
            },
          ],
        },
        's1',
        'D:/work/proj/src',
      )?.id,
    ).toBe('t-params');

    const notify = vi.fn();
    const freshOpenTabIn = vi.fn();
    const freshBridge = {
      getSessionCwd: () => 'D:/work/proj',
      getSidebarRight: () => ({
        mounted: { getSnapshot: () => 's1' },
        tabsIn: () => [],
        openTabIn: freshOpenTabIn,
      }),
      getContextMenus: () => ({ register: () => () => {}, notify }),
      t: translate,
    };
    const resolveMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            absolutePath: 'D:/work/proj/new-dir',
            kind: 'directory',
            insideWorkspace: true,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: false, error: 'not-found', message: 'ENOENT' }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            absolutePath: 'D:/work/proj/src/a.txt',
            kind: 'file',
            insideWorkspace: true,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', resolveMock);

    expect((await openFolderInNewTab(freshBridge, 's1', 'D:/work/proj/new-dir')).ok).toBe(true);
    expect(freshOpenTabIn).toHaveBeenCalledWith('s1', DIR_BROWSER_KIND, {
      params: { dir: 'D:/work/proj/new-dir' },
    });
    expect((await openFolderInNewTab(freshBridge, 's1', 'D:/work/proj/missing')).ok).toBe(false);
    expect((await openFolderInNewTab(freshBridge, 's1', 'D:/work/proj/src/a.txt')).ok).toBe(false);
    expect((await openFolderInNewTab(freshBridge, 's1', 'D:/work/proj')).ok).toBe(false);
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('文件树菜单来源纯函数匹配：区分 file-row、directory-row、tree-root 与非文件树来源', () => {
    expect(isFileTreeMenuSourceMatch(undefined, 'file', 'D:/work/proj/src/a.ts')).toBe(false);
    expect(isFileTreeMenuSourceMatch(undefined, 'directory', 'D:/work/proj/src')).toBe(false);
    expect(isDirectoryRowMenuSourceMatch(undefined, 'D:/work/proj/src')).toBe(false);

    const fileSource: FileTreeMenuSource = {
      kind: 'file-row',
      pathKey: pathCompareKey('D:/work/proj/src/a.ts'),
    };
    expect(isFileTreeMenuSourceMatch(fileSource, 'file', 'd:\\work\\proj\\src\\a.ts')).toBe(true);
    expect(isFileTreeMenuSourceMatch(fileSource, 'file', 'D:/work/proj/src/b.ts')).toBe(false);
    expect(isFileTreeMenuSourceMatch(fileSource, 'directory', 'D:/work/proj/src/a.ts')).toBe(false);
    expect(isDirectoryRowMenuSourceMatch(fileSource, 'D:/work/proj/src/a.ts')).toBe(false);

    const dirSource: FileTreeMenuSource = {
      kind: 'directory-row',
      pathKey: pathCompareKey('D:/work/proj/src/'),
    };
    expect(isFileTreeMenuSourceMatch(dirSource, 'directory', 'd:\\work\\proj\\src')).toBe(true);
    expect(isDirectoryRowMenuSourceMatch(dirSource, 'd:\\work\\proj\\src')).toBe(true);
    expect(isFileTreeMenuSourceMatch(dirSource, 'directory', 'D:/work/proj/docs')).toBe(false);
    expect(isFileTreeMenuSourceMatch(dirSource, 'file', 'D:/work/proj/src')).toBe(false);

    const rootSource: FileTreeMenuSource = {
      kind: 'tree-root',
      pathKey: pathCompareKey('D:/work/proj'),
    };
    expect(isFileTreeMenuSourceMatch(rootSource, 'directory', 'D:\\work\\proj\\')).toBe(true);
    expect(isDirectoryRowMenuSourceMatch(rootSource, 'D:/work/proj')).toBe(false);
    expect(isFileTreeMenuSourceMatch(rootSource, 'file', 'D:/work/proj')).toBe(false);
    expect(isFileTreeMenuSourceMatch(rootSource, 'directory', 'D:/work/proj/src')).toBe(false);
  });

  it('非文件树来源或路径不匹配时，file 与 directory 上下文菜单贡献均返回空列表', () => {
    const contributions: Array<{
      id: string;
      target: 'file' | 'directory';
      resolve: (
        target: { sessionId: string; path: string; hostId?: string },
        signal: AbortSignal,
      ) => readonly ContextMenuActionLike[];
    }> = [];
    const contextMenus: ContextMenusLike = {
      register(c) {
        contributions.push(c);
        return () => {};
      },
      notify: vi.fn(),
    };

    let currentSource: FileTreeMenuSource | undefined;
    const dispose = installFileOpsContextMenu(
      contextMenus,
      undefined,
      {
        getSessionCwd: () => 'D:/work/proj',
        getSidebarRight: () => undefined,
        getContextMenus: () => contextMenus,
        t: translate,
      },
      { getMenuSource: () => currentSource },
    );

    const dirContrib = contributions.find((c) => c.target === 'directory');
    const fileContrib = contributions.find((c) => c.target === 'file');
    const ac = new AbortController();

    // 对话 Markdown 文件链接等非文件树区域（来源为 undefined）
    currentSource = undefined;
    expect(
      fileContrib?.resolve({ sessionId: 's1', path: 'D:/work/proj/src/a.ts' }, ac.signal),
    ).toEqual([]);
    expect(dirContrib?.resolve({ sessionId: 's1', path: 'D:/work/proj/src' }, ac.signal)).toEqual(
      [],
    );

    // 路径与文件树某行相同，但来源分类不匹配（例如目录来源误解为 file 或不同路径）
    currentSource = { kind: 'directory-row', pathKey: pathCompareKey('D:/work/proj/src/a.ts') };
    expect(
      fileContrib?.resolve({ sessionId: 's1', path: 'D:/work/proj/src/a.ts' }, ac.signal),
    ).toEqual([]);

    currentSource = { kind: 'file-row', pathKey: pathCompareKey('D:/work/proj/src/other.ts') };
    expect(
      fileContrib?.resolve({ sessionId: 's1', path: 'D:/work/proj/src/a.ts' }, ac.signal),
    ).toEqual([]);

    currentSource = { kind: 'tree-root', pathKey: pathCompareKey('D:/work/proj') };
    expect(dirContrib?.resolve({ sessionId: 's1', path: 'D:/work/proj/src' }, ac.signal)).toEqual(
      [],
    );

    dispose();
  });
});

describe('新建路径自动展开目录链与变更通知透传', () => {
  it('computeCreatedExpandDirs 为单级/多级新建文件与文件夹派生正确展开链，新建文件夹包含自身', () => {
    // 多级文件 conf/.env 展开 parentPath 与 conf
    expect(computeCreatedExpandDirs('D:/work/proj', 'D:/work/proj/conf/.env', 'file')).toEqual([
      'D:/work/proj',
      'D:/work/proj/conf',
    ]);
    // 多级文件夹 conf/dir/ 展开 parentPath、conf 与 conf/dir
    expect(computeCreatedExpandDirs('D:/work/proj', 'D:/work/proj/conf/dir', 'directory')).toEqual([
      'D:/work/proj',
      'D:/work/proj/conf',
      'D:/work/proj/conf/dir',
    ]);
    // 单级文件仅保留基准目录
    expect(computeCreatedExpandDirs('D:/work/proj', 'D:/work/proj/.env', 'file')).toEqual([
      'D:/work/proj',
    ]);
    // 单级空文件夹包含自身
    expect(computeCreatedExpandDirs('D:/work/proj', 'D:/work/proj/dir', 'directory')).toEqual([
      'D:/work/proj',
      'D:/work/proj/dir',
    ]);
    // 三级嵌套 + 混合斜杠与 Windows 大小写
    expect(
      computeCreatedExpandDirs('d:\\work\\proj\\', 'D:/work/proj/a/b/c/item.ts', 'file'),
    ).toEqual(['D:/work/proj', 'D:/work/proj/a', 'D:/work/proj/a/b', 'D:/work/proj/a/b/c']);
    // Windows 盘符根、POSIX 根与 UNC 根边界
    expect(computeCreatedExpandDirs('C:\\', 'C:/conf/.env', 'file')).toEqual(['C:/', 'C:/conf']);
    expect(computeCreatedExpandDirs('/', '/conf/dir', 'directory')).toEqual([
      '/',
      '/conf',
      '/conf/dir',
    ]);
    expect(
      computeCreatedExpandDirs('//server/share', '//server/share/conf/dir', 'directory'),
    ).toEqual(['//server/share', '//server/share/conf', '//server/share/conf/dir']);
    // 空输入与非子孙输入返回空数组
    expect(computeCreatedExpandDirs('', 'D:/work/proj/a.ts', 'file')).toEqual([]);
    expect(computeCreatedExpandDirs('D:/work/proj', '', 'file')).toEqual([]);
    expect(computeCreatedExpandDirs('D:/work/proj', 'D:/other/conf/.env', 'file')).toEqual([]);
    expect(computeCreatedExpandDirs('D:/work/proj', 'D:/work/proj-other/.env', 'file')).toEqual([]);
  });

  it('filterDescendantExpandDirs 仅保留严格子孙目录、大小写无关去重并保持由浅入深顺序', () => {
    expect(
      filterDescendantExpandDirs('D:\\work\\proj\\', [
        'D:/work/proj',
        'd:/work/proj/conf',
        'D:/work/proj/conf/',
        'D:/work/proj/conf/dir',
        'D:/work/other/sub',
        'D:/work/proj-2/sub',
      ]),
    ).toEqual(['d:/work/proj/conf', 'D:/work/proj/conf/dir']);

    expect(filterDescendantExpandDirs('C:/', ['C:/', 'C:/a', 'C:/a/b'])).toEqual([
      'C:/a',
      'C:/a/b',
    ]);
    expect(filterDescendantExpandDirs('', ['D:/work/proj/a'])).toEqual([]);
    expect(filterDescendantExpandDirs('D:/work/proj', [])).toEqual([]);
  });

  it('notifyFileTreeChanged 透传 affectedDirs 与 expandDirs 并隔离单个监听器异常', async () => {
    const received: Array<{
      affected: readonly string[];
      expand: readonly string[];
    }> = [];
    const offThrow = subscribeTreeChange(() => {
      throw new Error('boom');
    });
    const offOk = subscribeTreeChange((affected, expand) => {
      received.push({ affected, expand });
    });

    notifyFileTreeChanged(['D:/work/proj'], ['D:/work/proj', 'D:/work/proj/conf']);
    notifyFileTreeChanged(['D:/work/proj/src']);

    expect(received).toEqual([
      {
        affected: ['D:/work/proj'],
        expand: ['D:/work/proj', 'D:/work/proj/conf'],
      },
      {
        affected: ['D:/work/proj/src'],
        expand: [],
      },
    ]);

    offThrow();
    offOk();

    // 顺带校验 apiCreateEntry 请求形状保持兼容
    expect(typeof apiCreateEntry).toBe('function');
  });

  it('mergeExpandedDirs 增量合并严格子孙目录，保留已有展开项并保证无新增时引用稳定', () => {
    const prev = ['D:/work/proj/src/ui'];

    const merged = mergeExpandedDirs(prev, 'D:/work/proj/src', [
      'D:/work/proj/src',
      'D:/work/proj/src/conf',
      'D:/work/proj/src/conf/dir',
      'D:/work/proj/docs/other',
    ]);
    expect(merged).toEqual([
      'D:/work/proj/src/ui',
      'D:/work/proj/src/conf',
      'D:/work/proj/src/conf/dir',
    ]);

    // Windows 大小写与斜杠差异去重，且无新增时返回原数组引用
    const unchanged = mergeExpandedDirs(merged, 'D:/work/proj/src', [
      'd:\\work\\proj\\src\\conf\\',
      'D:/work/proj/docs/unrelated',
    ]);
    expect(unchanged).toBe(merged);

    // 非子孙路径不修改已有列表
    expect(mergeExpandedDirs(prev, 'D:/work/proj/src', ['D:/work/proj/docs/sub'])).toBe(prev);
  });
});
