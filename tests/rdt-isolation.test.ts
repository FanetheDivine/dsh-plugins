// 真机测试纯逻辑单元测试：覆盖四重隔离路径重叠、安全清理边界、profile 校验、状态文件读写、锁定宿主版本与 GUI 日志解析。
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  buildPresetRegistryPatchLines,
  resolveMockPluginPaths,
  syncMockFiles,
  writeIsolationCordisPatch,
} from '../.agents/skills/real-device-test/scripts/plugin-ops.ts';
import {
  assertCleanableRunRoot,
  assertIsolationInvariants,
  assertValidProfileName,
  formatProfileName,
  normalizePathForCompare,
  parseGuiLog,
  pathsOverlap,
  readRdtState,
  resolveLockedDshVersion,
  resolveStateFilePath,
  resolveStateTarget,
  shouldReuseRunningGui,
  toSlashPath,
  writeRdtState,
} from '../.agents/skills/real-device-test/scripts/rdt-lib.ts';

describe('路径规范化、重叠检测与 profile 校验', () => {
  it('规范化反斜杠、末尾斜杠与 Windows 大小写差异', () => {
    expect(normalizePathForCompare('C:\\Users\\Demo\\.dsh\\', 'win32')).toBe('c:/users/demo/.dsh');
    expect(normalizePathForCompare('/tmp/dsh-rdt//', 'linux')).toBe('/tmp/dsh-rdt');
    expect(normalizePathForCompare('/Tmp/Dsh', 'linux')).toBe('/Tmp/Dsh');
  });

  it('toSlashPath 将反斜杠转为正斜杠并保留空格与其余字符', () => {
    expect(toSlashPath('C:\\Users\\admin\\AppData\\Local\\Temp\\rdt-state.json')).toBe(
      'C:/Users/admin/AppData/Local/Temp/rdt-state.json',
    );
    expect(toSlashPath('C:\\My Dir/sub\\rdt-state.json')).toBe('C:/My Dir/sub/rdt-state.json');
    expect(toSlashPath('/tmp/dsh-rdt-runs/rdt-1/rdt-state.json')).toBe(
      '/tmp/dsh-rdt-runs/rdt-1/rdt-state.json',
    );
    expect(toSlashPath('')).toBe('');
  });

  it('精确识别相等、父子包含与 POSIX 根路径重叠，排除同前缀兄弟目录', () => {
    expect(pathsOverlap('/tmp/a', '/tmp/a')).toBe(true);
    expect(pathsOverlap('/tmp/a/sub', '/tmp/a')).toBe(true);
    expect(pathsOverlap('/tmp/a', '/tmp/a/sub')).toBe(true);
    expect(pathsOverlap('/', '/home/tester/.dsh')).toBe(true);
    expect(pathsOverlap('/work/repo', '/')).toBe(true);
    expect(pathsOverlap('/tmp/a-other', '/tmp/a')).toBe(false);
  });

  it('校验 profile 名称合法性，拒绝路径穿越与非法字符', () => {
    expect(() => assertValidProfileName('rdt-20261229-001122-a3f9')).not.toThrow();
    expect(() => assertValidProfileName('custom_1.0')).not.toThrow();
    expect(() => assertValidProfileName('../escape')).toThrow(/非法 profile 名/);
    expect(() => assertValidProfileName('a..b')).toThrow(/非法 profile 名/);
    expect(() => assertValidProfileName('a/b')).toThrow(/非法 profile 名/);
    expect(() => assertValidProfileName('has space')).toThrow(/非法 profile 名/);
    expect(() => assertValidProfileName('')).toThrow(/非法 profile 名/);
  });
});

describe('四重隔离不变量与安全清理校验', () => {
  const validParams = {
    dshHome: '/tmp/dsh-rdt-runs/rdt-1/dsh-home',
    hostCache: '/tmp/dsh-rdt-host',
    repo: '/work/repo/worktrees/044-demo',
    primaryRepo: '/work/repo',
    workspace: '/tmp/dsh-rdt-runs/rdt-1/test-workspace',
    homeDir: '/home/tester',
    platform: 'linux' as const,
  };

  it('合法隔离路径通过四重校验', () => {
    expect(() => assertIsolationInvariants(validParams)).not.toThrow();
  });

  it('拒绝 DSH_HOME、宿主缓存与 ~/.dsh 或 POSIX 根目录重叠', () => {
    expect(() =>
      assertIsolationInvariants({ ...validParams, dshHome: '/home/tester/.dsh/sub' }),
    ).toThrow(/隔离校验失败/);
    expect(() =>
      assertIsolationInvariants({ ...validParams, hostCache: '/home/tester/.dsh' }),
    ).toThrow(/隔离校验失败/);
    expect(() => assertIsolationInvariants({ ...validParams, dshHome: '/' })).toThrow(
      /隔离校验失败/,
    );
    expect(() => assertIsolationInvariants({ ...validParams, workspace: '/' })).toThrow(
      /隔离校验失败/,
    );
  });

  it('拒绝测试工作区或 DSH_HOME 与仓库或主仓库重叠', () => {
    expect(() =>
      assertIsolationInvariants({ ...validParams, workspace: '/work/repo/sub-ws' }),
    ).toThrow(/隔离校验失败/);
    expect(() =>
      assertIsolationInvariants({
        ...validParams,
        dshHome: '/work/repo/worktrees/044-demo/tmp-home',
      }),
    ).toThrow(/隔离校验失败/);
  });

  it('assertCleanableRunRoot 拦截根目录、主目录、临时目录、宿主缓存、~/.dsh 及全部受保护仓库路径', () => {
    const cleanBase = {
      runRoot: '/tmp/dsh-rdt-runs/rdt-1',
      dshHome: '/tmp/dsh-rdt-runs/rdt-1/dsh-home',
      hostCache: '/tmp/dsh-rdt-host',
      tmpDir: '/tmp',
      repo: '/work/repo/worktrees/044-demo',
      primaryRepo: '/work/repo',
      cwd: '/work/other-cwd',
      gitTop: '/work/git-top',
      gitCommon: '/work/git-common/.git',
      homeDir: '/home/tester',
      platform: 'linux' as const,
    };
    expect(() => assertCleanableRunRoot(cleanBase)).not.toThrow();
    expect(() => assertCleanableRunRoot({ ...cleanBase, runRoot: '/' })).toThrow(/根目录/);
    expect(() =>
      assertCleanableRunRoot({
        runRoot: 'C:\\',
        dshHome: 'C:\\dsh-home',
        tmpDir: 'C:\\Temp',
        homeDir: 'C:\\Users\\Demo',
        platform: 'win32',
      }),
    ).toThrow(/根目录/);
    expect(() => assertCleanableRunRoot({ ...cleanBase, runRoot: '/home/tester' })).toThrow(
      /用户主目录/,
    );
    expect(() => assertCleanableRunRoot({ ...cleanBase, runRoot: '/tmp' })).toThrow(/系统临时目录/);
    expect(() =>
      assertCleanableRunRoot({
        ...cleanBase,
        runRoot: '/tmp/dsh-rdt-host',
        dshHome: '/tmp/dsh-rdt-host/dsh-home',
      }),
    ).toThrow(/宿主缓存重叠/);
    expect(() =>
      assertCleanableRunRoot({ ...cleanBase, runRoot: '/home/tester/.dsh/runs' }),
    ).toThrow(/用户 DSH 目录/);
    expect(() => assertCleanableRunRoot({ ...cleanBase, dshHome: '/tmp/other/dsh-home' })).toThrow(
      /不包含 DSH_HOME/,
    );
    expect(() =>
      assertCleanableRunRoot({
        ...cleanBase,
        runRoot: '/work/repo',
        dshHome: '/work/repo/dsh-home',
      }),
    ).toThrow(/重叠/);
    expect(() =>
      assertCleanableRunRoot({
        ...cleanBase,
        runRoot: '/work/other-cwd/sub',
        dshHome: '/work/other-cwd/sub/dsh-home',
      }),
    ).toThrow(/重叠/);
    expect(() =>
      assertCleanableRunRoot({
        ...cleanBase,
        runRoot: '/work/git-top/sub',
        dshHome: '/work/git-top/sub/dsh-home',
      }),
    ).toThrow(/重叠/);
    expect(() =>
      assertCleanableRunRoot({
        ...cleanBase,
        runRoot: '/work/git-common/sub',
        dshHome: '/work/git-common/sub/dsh-home',
      }),
    ).toThrow(/重叠/);
  });
});

describe('宿主锁定版本、profile 命名、状态文件与 GUI 日志解析', () => {
  it('resolveLockedDshVersion 要求全部 @deepseek-ai/dsh-* 锁定为同一确切版本', () => {
    expect(
      resolveLockedDshVersion({
        devDependencies: {
          '@deepseek-ai/dsh-agent': '0.2.2-rc.5',
          '@deepseek-ai/dsh-tools': '0.2.2-rc.5',
          typescript: '^7.1.2',
        },
      }),
    ).toBe('0.2.2-rc.5');

    expect(() =>
      resolveLockedDshVersion({
        devDependencies: {
          '@deepseek-ai/dsh-agent': '0.2.2-rc.5',
          '@deepseek-ai/dsh-tools': '0.2.2-rc.4',
        },
      }),
    ).toThrow(/版本不唯一/);

    expect(() =>
      resolveLockedDshVersion({
        devDependencies: { '@deepseek-ai/dsh-agent': '^0.2.2-rc.5' },
      }),
    ).toThrow(/锁定确切版本/);

    expect(() => resolveLockedDshVersion({ devDependencies: {} })).toThrow(/版本不唯一/);
  });

  it('formatProfileName 生成带随机后缀的并发安全 profile 名', () => {
    const fixed = new Date(Date.UTC(2026, 11, 28, 15, 4, 5));
    expect(formatProfileName(fixed, 'a3f9')).toBe('rdt-20261228-150405-a3f9');
  });

  it('resolveStateFilePath 优先取 --state，空白时回退 RDT_STATE_FILE，均缺省时报错', () => {
    expect(resolveStateFilePath('/tmp/a.json', { RDT_STATE_FILE: '/tmp/b.json' })).toBe(
      path.resolve('/tmp/a.json'),
    );
    expect(resolveStateFilePath('   ', { RDT_STATE_FILE: '/tmp/b.json' })).toBe(
      path.resolve('/tmp/b.json'),
    );
    expect(() => resolveStateFilePath('   ', { RDT_STATE_FILE: '  ' })).toThrow(/--state/);
    expect(() => resolveStateFilePath(undefined, {})).toThrow(/--state/);
  });

  it('resolveStateTarget 支持 --profile、并发独立性、互斥报错与优先级回退', () => {
    const customTmp = '/tmp/rdt-unit-tmp';
    expect(
      resolveStateTarget({
        profile: 'rdt-20261230-001122-a1b2',
        env: { RDT_STATE_FILE: '/tmp/env.json' },
        tmpDir: customTmp,
      }),
    ).toBe(
      path.join(
        path.resolve(customTmp),
        'dsh-rdt-runs',
        'rdt-20261230-001122-a1b2',
        'rdt-state.json',
      ),
    );

    const runA = resolveStateTarget({ profile: 'rdt-run-a', tmpDir: customTmp });
    const runB = resolveStateTarget({ profile: 'rdt-run-b', tmpDir: customTmp });
    expect(runA).not.toBe(runB);

    expect(resolveStateTarget({ state: '/tmp/custom.json', env: {}, tmpDir: customTmp })).toBe(
      path.resolve('/tmp/custom.json'),
    );

    expect(
      resolveStateTarget({ env: { RDT_STATE_FILE: '/tmp/env.json' }, tmpDir: customTmp }),
    ).toBe(path.resolve('/tmp/env.json'));

    expect(() =>
      resolveStateTarget({ state: '/tmp/a.json', profile: 'rdt-run-a', tmpDir: customTmp }),
    ).toThrow(/不能同时指定/);
    expect(() =>
      resolveStateTarget({ state: '  ', profile: 'rdt-run-a', tmpDir: customTmp }),
    ).toThrow(/不能同时指定/);
    expect(() => resolveStateTarget({ profile: '../escape', tmpDir: customTmp })).toThrow(
      /非法 profile 名/,
    );
    expect(() => resolveStateTarget({ profile: 'bad name', tmpDir: customTmp })).toThrow(
      /非法 profile 名/,
    );
    expect(() => resolveStateTarget({ env: {}, tmpDir: customTmp })).toThrow(/--profile/);
  });

  it('writeRdtState 与 readRdtState 支持原子读写并拦截非法 JSON、版本与缺失字段', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'rdt-state-unit-'));
    try {
      const validFile = path.join(dir, 'rdt-state.json');
      const state = {
        version: 1 as const,
        profile: 'rdt-20261229-001122-a1b2',
        runRoot: '/tmp/dsh-rdt-runs/rdt-1',
        dshHome: '/tmp/dsh-rdt-runs/rdt-1/dsh-home',
        hostCache: '/tmp/dsh-rdt-host',
        dshPkg: '/tmp/dsh-rdt-host/dsh-0.2.2-rc.5/node_modules/@deepseek-ai/dsh/package.json',
        dshVersion: '0.2.2-rc.5',
        profileDir: '/tmp/dsh-rdt-runs/rdt-1/dsh-home/profiles/rdt-20261229-001122-a1b2',
        repo: '/work/repo',
        pkgDir: '/work/repo/packages/template',
        pkgShort: 'template',
        primaryRepo: '/work/repo',
        workspace: '/tmp/dsh-rdt-runs/rdt-1/test-workspace',
        plugin: '@deepseek-ai/demo-plugin',
      };
      writeRdtState(validFile, state);
      expect(readRdtState(validFile)).toEqual(state);

      const brokenFile = path.join(dir, 'broken.json');
      writeFileSync(brokenFile, '{not-json', 'utf8');
      expect(() => readRdtState(brokenFile)).toThrow(/不是合法 JSON/);

      const wrongVerFile = path.join(dir, 'v2.json');
      writeFileSync(wrongVerFile, JSON.stringify({ ...state, version: 2 }), 'utf8');
      expect(() => readRdtState(wrongVerFile)).toThrow(/不支持的状态文件版本/);

      const missingFieldFile = path.join(dir, 'missing.json');
      writeFileSync(missingFieldFile, JSON.stringify({ ...state, workspace: '' }), 'utf8');
      expect(() => readRdtState(missingFieldFile)).toThrow(/缺少有效字段 workspace/);

      const badProfileFile = path.join(dir, 'bad-profile.json');
      writeFileSync(badProfileFile, JSON.stringify({ ...state, profile: '../bad' }), 'utf8');
      expect(() => readRdtState(badProfileFile)).toThrow(/非法 profile 名/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('parseGuiLog 去除 ANSI 转义并提取回环 URL、端口与 token', () => {
    const raw =
      '\x1B[32mServer ready:\x1B[0m http://127.0.0.1:43210/?token=abc_123-XYZ\r\nmore logs\r\n';
    expect(parseGuiLog(raw)).toEqual({
      url: 'http://127.0.0.1:43210/?token=abc_123-XYZ',
      port: '43210',
      token: 'abc_123-XYZ',
    });

    expect(parseGuiLog('ready at http://127.0.0.1:9000/')).toEqual({
      url: 'http://127.0.0.1:9000/',
      port: '9000',
      token: '',
    });

    expect(parseGuiLog('')).toEqual({ url: '', port: '', token: '' });
  });

  it('shouldReuseRunningGui 仅在未要求重启、无端口冲突且原实例存活可达时返回 true', () => {
    const base = {
      restart: false,
      requestedPort: 0,
      existingPid: 12345,
      stateGuiPort: 54321,
      stateGuiUrl: 'http://127.0.0.1:54321/?token=abc',
      alive: true,
      reachable: true,
    };
    expect(shouldReuseRunningGui(base)).toBe(true);
    expect(shouldReuseRunningGui({ ...base, requestedPort: 54321 })).toBe(true);

    expect(shouldReuseRunningGui({ ...base, restart: true })).toBe(false);
    expect(shouldReuseRunningGui({ ...base, requestedPort: 50000 })).toBe(false);
    expect(shouldReuseRunningGui({ ...base, existingPid: undefined })).toBe(false);
    expect(shouldReuseRunningGui({ ...base, existingPid: 0 })).toBe(false);
    expect(shouldReuseRunningGui({ ...base, stateGuiPort: undefined })).toBe(false);
    expect(shouldReuseRunningGui({ ...base, stateGuiPort: 0 })).toBe(false);
    expect(shouldReuseRunningGui({ ...base, stateGuiUrl: '' })).toBe(false);
    expect(shouldReuseRunningGui({ ...base, stateGuiUrl: '   ' })).toBe(false);
    expect(shouldReuseRunningGui({ ...base, alive: false })).toBe(false);
    expect(shouldReuseRunningGui({ ...base, reachable: false })).toBe(false);
  });

  it('buildPresetRegistryPatchLines 按预设配置生成 agent-preset-registry 补丁行', () => {
    expect(buildPresetRegistryPatchLines()).toEqual([]);
    expect(buildPresetRegistryPatchLines({})).toEqual([]);
    expect(buildPresetRegistryPatchLines({ defaultPreset: 'standard' })).toEqual([
      '- id: agent-preset-registry',
      '  config:',
      '    default: "standard"',
      '    legacyEnabled: true',
    ]);
    expect(
      buildPresetRegistryPatchLines({ defaultPreset: 'standard', legacyPresetsEnabled: false }),
    ).toEqual([
      '- id: agent-preset-registry',
      '  config:',
      '    default: "standard"',
      '    legacyEnabled: false',
    ]);
    expect(buildPresetRegistryPatchLines({ defaultPreset: 'ptc' })).toEqual([
      '- id: agent-preset-registry',
      '  config:',
      '    default: "ptc"',
    ]);
    expect(buildPresetRegistryPatchLines({ legacyPresetsEnabled: true })).toEqual([
      '- id: agent-preset-registry',
      '  config:',
      '    legacyEnabled: true',
    ]);
  });
});

describe('rdt-mock 独立目录同步与 HMR 补丁配置', () => {
  it('resolveMockPluginPaths 返回独立 rdt-mock 子目录与文件路径', () => {
    const profileDir = path.join('/tmp', 'dsh-rdt-runs', 'rdt-1', 'profile');
    expect(resolveMockPluginPaths(profileDir)).toEqual({
      mockDir: path.join(profileDir, 'rdt-mock'),
      providerPath: path.join(profileDir, 'rdt-mock', 'mock-provider.ts'),
      directivePath: path.join(profileDir, 'rdt-mock', 'mock-directive.ts'),
    });
  });

  it('syncMockFiles 同步并改写相对 mock-directive 导入，源文件缺失时抛错', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'rdt-mock-sync-test-'));
    try {
      const srcDir = path.join(dir, 'src');
      const profileDir = path.join(dir, 'profile');
      const directiveSrc = path.join(srcDir, 'mock-directive.ts');
      const missingSrc = path.join(srcDir, 'missing.ts');

      expect(() =>
        syncMockFiles({
          profileDir,
          mockProviderSrc: missingSrc,
          mockDirectiveSrc: directiveSrc,
        }),
      ).toThrow(/mock-provider 源文件不存在/);

      writeFileSync(
        path.join(dir, 'provider.ts'),
        "import { plain } from '../../../.agents/skills/real-device-test/scripts/mock-directive.ts';\nexport const ok = Boolean(plain);\n",
        'utf8',
      );
      expect(() =>
        syncMockFiles({
          profileDir,
          mockProviderSrc: path.join(dir, 'provider.ts'),
          mockDirectiveSrc: missingSrc,
        }),
      ).toThrow(/mock-directive 源文件不存在/);

      writeFileSync(path.join(dir, 'directive.ts'), 'export const plain = () => "";\n', 'utf8');
      const synced = syncMockFiles({
        profileDir,
        mockProviderSrc: path.join(dir, 'provider.ts'),
        mockDirectiveSrc: path.join(dir, 'directive.ts'),
      });
      expect(synced).toEqual(resolveMockPluginPaths(profileDir));
      expect(readFileSync(synced.providerPath, 'utf8')).toBe(
        "import { plain } from './mock-directive.ts';\nexport const ok = Boolean(plain);\n",
      );
      expect(readFileSync(synced.directivePath, 'utf8')).toBe('export const plain = () => "";\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('writeIsolationCordisPatch 将 rdt-mock 指向独立子目录并自动去重纳入 hmr.config.root', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'rdt-patch-hmr-test-'));
    try {
      const profileDir = path.join(dir, 'profile');
      const patchFile = path.join(profileDir, 'cordis.patch.yml');
      const distRoot = path.join(dir, 'pkg', 'dist');
      const { mockDir, providerPath } = resolveMockPluginPaths(profileDir);

      writeIsolationCordisPatch({
        patchFile,
        profileDir,
        hmrRoots: [distRoot, mockDir],
        welcome: '2027-01',
      });

      const content = readFileSync(patchFile, 'utf8');
      const slashDist = distRoot.replace(/\\/g, '/');
      const slashMock = mockDir.replace(/\\/g, '/');
      expect(content).toContain(
        `root: [${JSON.stringify(slashDist)}, ${JSON.stringify(slashMock)}]`,
      );
      expect(content).toContain(
        `name: ${JSON.stringify(pathToFileURL(path.resolve(providerPath)).href)}`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
