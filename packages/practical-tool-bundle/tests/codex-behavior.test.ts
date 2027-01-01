// 简洁模式行为子行测试：分平台完整系统提示词注册、7 工具描述动态解析、预设作用域工具根与卸载释放。
import { describe, expect, it } from 'vitest';

import {
  apply,
  buildFileReferencesSection,
  buildLiteCompletePrompt,
  buildShellExitRule,
  buildUsingYourToolsSection,
  COMPLETE_SECTION,
  COMPLETE_SECTION_NAME,
  createCompletePromptSection,
  inject,
  name,
  resolveCodexBehaviorOptions,
} from '../src/codex-behavior/index.ts';
import {
  hasParameter,
  isGitBashTool,
  LITE_TOOL_DESCRIPTION_NAMES,
  resolveLiteToolDescription,
} from '../src/codex-behavior/tool-descriptions.ts';
import {
  createLiteToolDescriptionRegistry,
  type LiteToolDefinitionLike,
  type LiteToolRegistryLike,
  wrapLiteToolDefinition,
} from '../src/codex-behavior/tool-root.ts';
import { makeCtx } from './helpers.ts';

/** 一次 section 注册结构。 */
interface SectionSpec {
  readonly name: string;
  readonly order: number;
  readonly complete?: boolean;
  readonly interpolate?: boolean;
  readonly text: string;
}

/** 非简洁模式自带的工具名，不得出现在提示词与工具描述覆写中。 */
const NON_LITE_TOOL_NAMES = ['skill_search', 'change_workdir', 'mcp_manage'] as const;

/** 不在覆写范围内的官方与全局工具名，须原样透传。 */
const PASSTHROUGH_TOOL_NAMES = [
  'read_image',
  'job_output',
  'job_list',
  'job_kill',
  'skill',
  'skill_search',
  'subagent',
  'send_message',
  'web_search',
  'web_fetch',
  'change_workdir',
  'mcp_manage',
  'unknown_custom_tool',
] as const;

/** 构造最小测试工具定义。 */
function makeTool(
  toolName: string,
  options: {
    readonly description?: string;
    readonly params?: readonly string[];
    readonly withCallbacks?: boolean;
  } = {},
): LiteToolDefinitionLike {
  const properties: Record<string, unknown> = {};
  for (const param of options.params ?? []) {
    properties[param] = { type: 'string' };
  }
  const base: Record<string, unknown> = {
    name: toolName,
    description: options.description ?? `Original description for ${toolName}`,
    parameters: { type: 'object', properties },
    output: {
      render: (_args: unknown, value: unknown) => [{ type: 'text', text: String(value) }],
    },
    execute: async () => 'orig-result',
  };
  if (options.withCallbacks === true) {
    base.presentCall = () => ({ title: 'orig-call' });
    base.presentResult = () => ({ title: 'orig-result' });
  }
  return base as LiteToolDefinitionLike;
}

/** 模拟宿主 `dsh-exec-host-policy` 的 `copyDefinition`（按属性描述符派生副本）。 */
function copyDefinitionLikeHost<T extends object>(definition: T): T & { origin: T } {
  const descriptors: Record<string, PropertyDescriptor> =
    Object.getOwnPropertyDescriptors(definition);
  descriptors.origin = {
    value: definition,
    enumerable: true,
    configurable: true,
    writable: false,
  };
  return Object.create(Object.getPrototypeOf(definition), descriptors) as T & { origin: T };
}

/** 在公共模拟 ctx 上补系统提示词与工具根服务。 */
function makeHost(options: { readonly withSetRoot?: boolean } = {}) {
  const ctx = makeCtx();
  const sections: SectionSpec[] = [];
  const roots: LiteToolRegistryLike[] = [];
  let disposedSections = 0;
  let disposedRoots = 0;

  const tools: Record<string, unknown> = {};
  if (options.withSetRoot !== false) {
    tools.setRoot = (registry: LiteToolRegistryLike) => {
      roots.push(registry);
      return () => {
        disposedRoots += 1;
        return true;
      };
    };
  }

  Object.assign(ctx as unknown as Record<string, unknown>, {
    systemPrompt: {
      section(spec: SectionSpec) {
        sections.push(spec);
        return () => {
          disposedSections += 1;
          return true;
        };
      },
    },
    tools,
  });

  return {
    ctx,
    sections,
    roots,
    disposedSections: () => disposedSections,
    disposedRoots: () => disposedRoots,
  };
}

describe('codex-behavior: 完整系统提示词与插件生命周期', () => {
  it('插件名与依赖正确声明', () => {
    expect(name).toBe('codex-behavior');
    expect(inject).toEqual(['systemPrompt', 'tools']);
  });

  it('注册唯一 complete: true 且禁用插值的系统提示词段，不含模板占位与非自带工具名', () => {
    const host = makeHost();
    apply(host.ctx);

    expect(host.sections).toHaveLength(1);
    const section = host.sections[0];
    expect(section).toEqual(COMPLETE_SECTION);
    expect(section?.name).toBe(COMPLETE_SECTION_NAME);
    expect(section?.order).toBe(0);
    expect(section?.complete).toBe(true);
    expect(section?.interpolate).toBe(false);

    for (const platform of ['win32', 'linux', 'darwin'] as const) {
      const text = buildLiteCompletePrompt(platform);
      expect(text.trim().length).toBeGreaterThan(0);
      expect(text).not.toContain('{{');
      expect(text).not.toMatch(/mock-model|GPT-?5|DeepSeek-?V\d|claude|qoder|zcode/i);
      expect(text).not.toMatch(/\bbash\b|\bpwsh\b/i);
      expect(text).not.toContain('`shell`');
      for (const forbiddenTool of NON_LITE_TOOL_NAMES) {
        expect(text).not.toContain(forbiddenTool);
      }
    }
  });

  it('按显式平台参数区分 Windows 与 POSIX 进程退出规则，脱离宿主机状态确定性输出', () => {
    const winRule = buildShellExitRule('win32');
    const linuxRule = buildShellExitRule('linux');
    const darwinRule = buildShellExitRule('darwin');

    expect(winRule.trim().length).toBeGreaterThan(0);
    expect(linuxRule.trim().length).toBeGreaterThan(0);
    expect(winRule).not.toBe(linuxRule);
    expect(linuxRule).toBe(darwinRule);

    const winPrompt = buildLiteCompletePrompt('win32');
    const linuxPrompt = buildLiteCompletePrompt('linux');
    const darwinPrompt = buildLiteCompletePrompt('darwin');

    expect(winPrompt).not.toBe(linuxPrompt);
    expect(linuxPrompt).toBe(darwinPrompt);
    expect(winPrompt).toContain(winRule);
    expect(winPrompt).not.toContain(linuxRule);
    expect(linuxPrompt).toContain(linuxRule);
    expect(linuxPrompt).not.toContain(winRule);

    for (const platform of ['win32', 'linux', 'darwin'] as const) {
      const builtSection = createCompletePromptSection(platform);
      expect(builtSection).toEqual({
        name: COMPLETE_SECTION_NAME,
        order: 0,
        complete: true,
        interpolate: false,
        text: buildLiteCompletePrompt(platform),
      });
    }
  });

  it('按显式平台参数区分 Windows 与 POSIX 独立文件引用段落，隔离跨平台路径示例并置于段末', () => {
    const winRefSection = buildFileReferencesSection('win32');
    const linuxRefSection = buildFileReferencesSection('linux');
    const darwinRefSection = buildFileReferencesSection('darwin');

    expect(winRefSection.trim().length).toBeGreaterThan(0);
    expect(linuxRefSection.trim().length).toBeGreaterThan(0);
    expect(winRefSection).not.toBe(linuxRefSection);
    expect(linuxRefSection).toBe(darwinRefSection);
    expect(winRefSection).toMatch(/\]\([A-Za-z]:\//);
    expect(winRefSection).not.toMatch(/\]\(\//);
    expect(linuxRefSection).toMatch(/\]\(\//);
    expect(linuxRefSection).not.toMatch(/\]\([A-Za-z]:\//);

    for (const section of [winRefSection, linuxRefSection, darwinRefSection]) {
      expect(section.startsWith('## ')).toBe(true);
      expect(section).not.toContain('\n\n\n');
      expect(section.endsWith('\n')).toBe(false);
    }

    const winPrompt = buildLiteCompletePrompt('win32');
    const linuxPrompt = buildLiteCompletePrompt('linux');
    const darwinPrompt = buildLiteCompletePrompt('darwin');

    expect(winPrompt.endsWith(`\n\n${winRefSection}`)).toBe(true);
    expect(winPrompt).not.toContain(linuxRefSection);
    expect(linuxPrompt.endsWith(`\n\n${linuxRefSection}`)).toBe(true);
    expect(linuxPrompt).not.toContain(winRefSection);
    expect(darwinPrompt.endsWith(`\n\n${darwinRefSection}`)).toBe(true);
  });

  it('Windows 与 POSIX 资源引用段落以 Resource references 三段式组织总纲、本地文件与完整协议 URL 且独立于开关生效', () => {
    const switchCombos = [
      { subagent: true, web: true },
      { subagent: false, web: true },
      { subagent: true, web: false },
      { subagent: false, web: false },
    ] as const;

    const bulletsByPlatform = new Map<'win32' | 'linux' | 'darwin', string[]>();

    for (const platform of ['win32', 'linux', 'darwin'] as const) {
      const refSection = buildFileReferencesSection(platform);
      expect(refSection.startsWith('## Resource references\n\n')).toBe(true);

      const bullets = refSection.split('\n').filter((line) => line.startsWith('- '));
      expect(bullets).toHaveLength(3);
      bulletsByPlatform.set(platform, bullets);

      const [generalBullet, localFileBullet, urlBullet] = bullets;
      expect(generalBullet).toContain('[label](destination)');
      if (platform === 'win32') {
        expect(localFileBullet).toMatch(/\]\([A-Za-z]:\//);
        expect(localFileBullet).not.toMatch(/\]\(\//);
      } else {
        expect(localFileBullet).toMatch(/\]\(\//);
        expect(localFileBullet).not.toMatch(/\]\([A-Za-z]:\//);
      }
      expect(localFileBullet).toContain('#L10');

      expect(urlBullet).toContain('http://');
      expect(urlBullet).toContain('https://');
      expect(urlBullet).toMatch(/\[[^\]]+\]\(https?:\/\/[^)\s]+\)/);
      expect(urlBullet).not.toMatch(/`web_search`|`web_fetch`/);

      for (const options of switchCombos) {
        const prompt = buildLiteCompletePrompt(platform, options);
        expect(prompt.endsWith(`\n\n${refSection}`)).toBe(true);
      }
    }

    const winBullets = bulletsByPlatform.get('win32');
    const linuxBullets = bulletsByPlatform.get('linux');
    expect(winBullets?.[0]).toBe(linuxBullets?.[0]);
    expect(winBullets?.[1]).not.toBe(linuxBullets?.[1]);
    expect(winBullets?.[2]).toBe(linuxBullets?.[2]);
  });

  it('Using your tools 不含 @path 条目、subagent 位于段末，并按 4 种开关组合条件省略条目', () => {
    /** 提取 Using your tools 段的顶层 `- ` 条目列表。 */
    const topItemsOf = (section: string): string[] =>
      section.split('\n').filter((line) => line.startsWith('- '));

    for (const platform of ['win32', 'linux'] as const) {
      const bothOn = buildUsingYourToolsSection(platform, { subagent: true, web: true });
      const itemsBoth = topItemsOf(bothOn);
      expect(bothOn).not.toContain('`@path`');
      expect(bothOn).not.toContain('\n\n\n');
      expect(bothOn.endsWith('\n')).toBe(false);

      const webIndex = itemsBoth.findIndex(
        (line) => line.includes('`web_search`') && line.includes('`web_fetch`'),
      );
      const subagentIndex = itemsBoth.findIndex(
        (line) => line.includes('`subagent`') && line.includes('`send_message`'),
      );
      expect(webIndex).toBeGreaterThan(-1);
      expect(subagentIndex).toBe(itemsBoth.length - 1);
      expect(subagentIndex).toBeGreaterThan(webIndex);

      const noSubagent = buildUsingYourToolsSection(platform, { subagent: false, web: true });
      const itemsNoSubagent = topItemsOf(noSubagent);
      expect(noSubagent).not.toContain('`subagent`');
      expect(noSubagent).not.toContain('`send_message`');
      expect(itemsNoSubagent).toHaveLength(itemsBoth.length - 1);
      expect(itemsNoSubagent[itemsNoSubagent.length - 1]).toContain('`web_search`');
      expect(noSubagent).not.toContain('\n\n\n');

      const noWeb = buildUsingYourToolsSection(platform, { subagent: true, web: false });
      const itemsNoWeb = topItemsOf(noWeb);
      expect(noWeb).not.toContain('`web_search`');
      expect(noWeb).not.toContain('`web_fetch`');
      expect(itemsNoWeb).toHaveLength(itemsBoth.length - 1);
      expect(itemsNoWeb[itemsNoWeb.length - 1]).toContain('`subagent`');
      expect(noWeb).not.toContain('\n\n\n');

      const bothOff = buildUsingYourToolsSection(platform, { subagent: false, web: false });
      const itemsBothOff = topItemsOf(bothOff);
      expect(bothOff).not.toContain('`subagent`');
      expect(bothOff).not.toContain('`send_message`');
      expect(bothOff).not.toContain('`web_search`');
      expect(bothOff).not.toContain('`web_fetch`');
      expect(itemsBothOff).toHaveLength(itemsBoth.length - 2);
      expect(bothOff).not.toContain('\n\n\n');

      expect(buildLiteCompletePrompt(platform, { subagent: false, web: false })).toContain(bothOff);
    }
  });

  it('resolveCodexBehaviorOptions 安全解包 Volatile 与非法输入并仅在显式 false 时关闭', () => {
    expect(resolveCodexBehaviorOptions(undefined)).toEqual({ subagent: true, web: true });
    expect(resolveCodexBehaviorOptions(null)).toEqual({ subagent: true, web: true });
    expect(resolveCodexBehaviorOptions('invalid')).toEqual({ subagent: true, web: true });
    expect(resolveCodexBehaviorOptions({ subagent: 'false', web: 0 })).toEqual({
      subagent: true,
      web: true,
    });
    expect(
      resolveCodexBehaviorOptions({
        subagent: { get: () => false },
        web: { get: () => true },
      }),
    ).toEqual({ subagent: false, web: true });
    expect(
      resolveCodexBehaviorOptions({
        subagent: {
          get() {
            throw new Error('detached');
          },
        },
        web: false,
      }),
    ).toEqual({ subagent: true, web: false });
  });

  it('apply 按传入配置注册对应系统提示词段', () => {
    const host = makeHost();
    apply(host.ctx, { subagent: false, web: false });
    expect(host.sections).toHaveLength(1);
    expect(host.sections[0]).toEqual(
      createCompletePromptSection(process.platform, { subagent: false, web: false }),
    );
    expect(host.sections[0]?.text).not.toContain('`subagent`');
    expect(host.sections[0]?.text).not.toContain('`web_search`');
  });

  it('同时安装工具描述根并在卸载时释放全部注册', () => {
    const host = makeHost();
    apply(host.ctx);
    expect(host.sections).toHaveLength(1);
    expect(host.roots).toHaveLength(1);

    host.ctx._dispose();
    expect(host.disposedSections()).toBe(1);
    expect(host.disposedRoots()).toBe(1);
  });

  it('宿主缺少 tools.setRoot 时安全降级且不影响系统提示词注册', () => {
    const host = makeHost({ withSetRoot: false });
    expect(() => apply(host.ctx)).not.toThrow();
    expect(host.sections).toHaveLength(1);
    expect(host.roots).toHaveLength(0);

    host.ctx._dispose();
    expect(host.disposedSections()).toBe(1);
  });
});

describe('codex-behavior: 7 工具描述覆写解析', () => {
  it('仅覆盖 bash/pwsh/read/edit/write/glob/grep 共 7 个工具，其余工具返回 undefined 原样透传', () => {
    expect(LITE_TOOL_DESCRIPTION_NAMES).toEqual([
      'bash',
      'pwsh',
      'read',
      'edit',
      'write',
      'glob',
      'grep',
    ]);

    for (const toolName of LITE_TOOL_DESCRIPTION_NAMES) {
      const resolved = resolveLiteToolDescription(makeTool(toolName));
      expect(typeof resolved).toBe('string');
      expect(resolved?.trim().length).toBeGreaterThan(0);
      expect(resolved).not.toContain('{{');
      expect(resolved).not.toMatch(/mock-model|GPT-?5|DeepSeek-?V\d|claude|qoder|zcode/i);
      for (const forbiddenTool of NON_LITE_TOOL_NAMES) {
        expect(resolved).not.toContain(forbiddenTool);
      }
    }

    for (const toolName of PASSTHROUGH_TOOL_NAMES) {
      expect(resolveLiteToolDescription(makeTool(toolName))).toBeUndefined();
    }
  });

  it('bash 区分 Windows Git Bash 与 POSIX 环境，且 bash/pwsh 按参数动态增减引导', () => {
    const gitBash = makeTool('bash', {
      description: 'Execute in local Windows Git Bash (MSYS2) with MSYS_NO_PATHCONV=1.',
      params: ['command'],
    });
    const posixBash = makeTool('bash', {
      description: 'Execute a bash command in a fresh shell.',
      params: ['command', 'workdir', 'description'],
    });
    const slimPwsh = makeTool('pwsh', { params: ['command'] });
    const fullPwsh = makeTool('pwsh', { params: ['command', 'workdir', 'description'] });

    expect(isGitBashTool(gitBash)).toBe(true);
    expect(isGitBashTool(posixBash)).toBe(false);

    const gitBashDesc = resolveLiteToolDescription(gitBash) ?? '';
    const posixBashDesc = resolveLiteToolDescription(posixBash) ?? '';
    expect(gitBashDesc).not.toBe(posixBashDesc);
    expect(gitBashDesc).toContain('MSYS_NO_PATHCONV=1');
    expect(gitBashDesc).not.toContain('`workdir`');
    expect(gitBashDesc).not.toContain('`description`');

    expect(posixBashDesc).not.toContain('MSYS_NO_PATHCONV=1');
    expect(posixBashDesc).toContain('`workdir`');
    expect(posixBashDesc).toContain('`description`');

    const slimPwshDesc = resolveLiteToolDescription(slimPwsh) ?? '';
    const fullPwshDesc = resolveLiteToolDescription(fullPwsh) ?? '';
    expect(slimPwshDesc).not.toBe(fullPwshDesc);
    expect(slimPwshDesc).not.toContain('`workdir`');
    expect(slimPwshDesc).not.toContain('`description`');
    expect(fullPwshDesc).toContain('`workdir`');
    expect(fullPwshDesc).toContain('`description`');
  });

  it('同参数的 bash 与 pwsh 路由表按各自 shell 区分，重复解析结果稳定', () => {
    /** 取描述中的工具路由条目。 */
    const routesOf = (description: string) =>
      description.split('\n').filter((line) => line.startsWith('- '));
    const bash = makeTool('bash', { params: ['command'] });
    const gitBash = makeTool('bash', { description: 'Git Bash', params: ['command'] });
    const pwsh = makeTool('pwsh', { params: ['command'] });

    const bashRoutes = routesOf(resolveLiteToolDescription(bash) ?? '');
    const gitBashRoutes = routesOf(resolveLiteToolDescription(gitBash) ?? '');
    const pwshRoutes = routesOf(resolveLiteToolDescription(pwsh) ?? '');

    expect(bashRoutes).toHaveLength(5);
    expect(pwshRoutes).toHaveLength(5);
    expect(gitBashRoutes).toEqual(bashRoutes);
    for (const [index, route] of bashRoutes.entries()) {
      expect(pwshRoutes[index]).not.toBe(route);
    }

    const pwshDescription = resolveLiteToolDescription(pwsh) ?? '';
    for (const command of ['`ls`', '`cat`', '`find`', '`sed -i`']) {
      expect(pwshDescription).not.toContain(command);
    }

    for (const tool of [bash, gitBash, pwsh]) {
      const description = resolveLiteToolDescription(tool) ?? '';
      expect(resolveLiteToolDescription({ ...tool, description })).toBe(description);
    }
  });

  it('畸形 parameters 与非字符串 description 安全降级不抛错', () => {
    expect(hasParameter(undefined, 'workdir')).toBe(false);
    expect(hasParameter(null, 'workdir')).toBe(false);
    expect(hasParameter({ properties: null }, 'workdir')).toBe(false);
    expect(isGitBashTool({ name: 'bash', description: 123 })).toBe(false);
    expect(() =>
      resolveLiteToolDescription({
        name: 'bash',
        description: '',
        parameters: null as unknown as Record<string, unknown>,
      }),
    ).not.toThrow();
  });
});

describe('codex-behavior: 预设作用域工具根注册表与实时包装', () => {
  it('7 个目标工具返回稳定缓存引用且不修改原始对象，其余官方与全局工具原样透传', () => {
    const registry = createLiteToolDescriptionRegistry();
    const readTool = makeTool('read', { description: 'Host original read' });
    const jobOutTool = makeTool('job_output', { description: 'Host original job_output' });
    const changeWorkdirTool = makeTool('change_workdir', {
      description: 'Host original change_workdir',
    });

    const allTools = [readTool, jobOutTool, changeWorkdirTool];
    const unregister = registry.include({
      get: (toolName) => allTools.find((t) => t.name === toolName),
      getAll: () => allTools,
    });

    const first = registry.get('read');
    const second = registry.get('read');
    const fromAll = registry.getAll();

    expect(first).toBeDefined();
    expect(first).toBe(second);
    expect(fromAll[0]).toBe(first);
    expect(fromAll[1]).toBe(jobOutTool);
    expect(fromAll[2]).toBe(changeWorkdirTool);
    expect(first?.description).not.toBe('Host original read');
    expect(readTool.description).toBe('Host original read');
    expect(registry.get('job_output')?.description).toBe('Host original job_output');
    expect(registry.get('change_workdir')?.description).toBe('Host original change_workdir');

    unregister();
    expect(registry.get('read')).toBeUndefined();
    expect(registry.getAll()).toEqual([]);
  });

  it('与 decorateBashTool、applyInPlaceToolPatch 及 copyDefinition 描述符派生实时协同', async () => {
    const rawBash = makeTool('bash', {
      description: 'Original posix bash',
      params: ['command', 'workdir', 'description'],
      withCallbacks: true,
    });
    const wrapped = wrapLiteToolDefinition(rawBash);
    const offered = copyDefinitionLikeHost(wrapped);

    expect(offered.description).not.toContain('MSYS_NO_PATHCONV=1');
    expect(offered.description).toContain('`workdir`');

    const decoratedExec = async () => 'git-bash-result';
    (offered as Record<string, unknown>).description =
      'Execute in local Windows Git Bash (MSYS2) with MSYS_NO_PATHCONV=1.';
    (offered as Record<string, unknown>).execute = decoratedExec;

    expect(rawBash.description).toContain('Git Bash');
    expect(offered.description).toContain('MSYS_NO_PATHCONV=1');
    expect(await offered.execute?.({}, {})).toBe('git-bash-result');

    (rawBash as Record<string, unknown>).parameters = {
      type: 'object',
      properties: { command: { type: 'string' } },
    };
    const slimExec = async () => 'slim-exec-result';
    (rawBash as Record<string, unknown>).execute = slimExec;

    expect(offered.parameters).toBe(rawBash.parameters);
    expect(offered.description).toContain('MSYS_NO_PATHCONV=1');
    expect(offered.description).not.toContain('`workdir`');
    expect(offered.description).not.toContain('`description`');
    expect(await offered.execute?.({}, {})).toBe('slim-exec-result');
  });

  it('底层对象初始缺少 isConcurrencySafe 时，包装与派生拷贝仍实时透传新增、修改与删除', () => {
    const rawBash = makeTool('bash', {
      description: 'Original posix bash',
      params: ['command'],
      withCallbacks: true,
    });
    const wrapped = wrapLiteToolDefinition(rawBash);
    const offered = copyDefinitionLikeHost(wrapped);

    expect((wrapped as Record<string, unknown>).isConcurrencySafe).toBeUndefined();
    expect((offered as Record<string, unknown>).isConcurrencySafe).toBeUndefined();

    const alwaysSafe = () => true;
    (rawBash as Record<string, unknown>).isConcurrencySafe = alwaysSafe;
    expect((wrapped as Record<string, unknown>).isConcurrencySafe).toBe(alwaysSafe);
    expect((offered as Record<string, unknown>).isConcurrencySafe).toBe(alwaysSafe);
    expect(((offered as Record<string, unknown>).isConcurrencySafe as () => boolean)()).toBe(true);

    const writtenThrough = () => false;
    (offered as Record<string, unknown>).isConcurrencySafe = writtenThrough;
    expect((rawBash as Record<string, unknown>).isConcurrencySafe).toBe(writtenThrough);
    expect((wrapped as Record<string, unknown>).isConcurrencySafe).toBe(writtenThrough);

    delete (rawBash as Record<string, unknown>).isConcurrencySafe;
    expect((wrapped as Record<string, unknown>).isConcurrencySafe).toBeUndefined();
    expect((offered as Record<string, unknown>).isConcurrencySafe).toBeUndefined();
  });

  it('冻结/只读底层对象安全可读可写，且不凭空暴露缺失回调键', () => {
    const minimalTool = Object.freeze({
      name: 'glob',
      description: 'Frozen glob description',
      parameters: Object.freeze({ type: 'object', properties: {} }),
    }) as LiteToolDefinitionLike;

    const wrapped = wrapLiteToolDefinition(minimalTool);
    expect(wrapped.description).not.toBe('Frozen glob description');
    expect(Object.hasOwn(wrapped, 'presentCall')).toBe(false);
    expect(Object.hasOwn(wrapped, 'presentResult')).toBe(false);
    expect(() => {
      (wrapped as Record<string, unknown>).description = 'ignored write';
    }).not.toThrow();
    expect(minimalTool.description).toBe('Frozen glob description');
  });

  it('register 自有条目优先于 include 来源且去重，释放后回落到 include 来源', () => {
    const registry = createLiteToolDescriptionRegistry();
    const includedRead = makeTool('read', { description: 'Included read' });
    const ownRead = makeTool('read', { description: 'Own read', params: ['file_path'] });

    registry.include({
      get: (toolName) => (toolName === 'read' ? includedRead : undefined),
      getAll: () => [includedRead],
    });
    const disposeOwn = registry.register(ownRead);

    expect(registry.get('read')?.parameters).toBe(ownRead.parameters);
    expect(registry.getAll()).toHaveLength(1);

    disposeOwn();
    expect(registry.get('read')?.parameters).toBe(includedRead.parameters);
    expect(registry.getAll()).toHaveLength(1);
  });
});
