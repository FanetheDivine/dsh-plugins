// 精简工具 Schema 行测试：仅移除沙箱提权参数并保留原始顶层描述、PTC 跳过、tools/change 重同步与热卸载恢复。
import { describe, expect, it, vi } from 'vitest';

import { BASH_DESCRIPTION, decorateBashTool } from '../src/bash-instead-of-pwsh/description.ts';
import { createLiteToolDescriptionRegistry } from '../src/codex-behavior/tool-root.ts';
import { applyInPlaceToolPatch, restoreInPlaceTool } from '../src/slim-tool-schema/in-place.ts';
import {
  type AgentLike,
  apply,
  inject,
  name,
  usesCustomExecutor,
} from '../src/slim-tool-schema/index.ts';
import {
  isSlimShellTarget,
  PARALLEL_SHELL_CONCURRENCY_SAFE,
  slimToolDefinition,
  stripInvalidDescriptionArg,
  stripSandboxParameters,
  stripShellDescriptionGuidance,
  stripWorkdirFromArgs,
  stripWorkdirFromDescription,
  type ToolDefinitionLike,
} from '../src/slim-tool-schema/transform.ts';
import {
  notifyShellToolsChanged,
  releaseScopedShellShadow,
} from '../src/tool-change-coordinator.ts';
import { makeCtx } from './helpers.ts';

/** 造一个带沙箱提权参数的工具定义。 */
function makeTool(
  toolName: string,
  description: string,
  extraProps: Record<string, unknown> = {},
  required: string[] = ['command', 'description'],
): ToolDefinitionLike {
  const execute = vi.fn(async (args: unknown) => ({ ok: true, args }));
  const presentCall = vi.fn((args: unknown) => ({ card: 'terminal', args }));
  const presentResult = vi.fn((args: unknown, result: unknown) => ({
    card: 'terminal',
    args,
    result,
  }));
  return {
    name: toolName,
    description,
    parameters: {
      type: 'object',
      properties: {
        ...extraProps,
        sandbox_permissions: { type: 'string', enum: ['workspace-write', 'danger-full-access'] },
        justification: { type: 'string', description: 'why' },
      },
      required,
    },
    output: { schema: { type: 'object' }, render: () => [] },
    execute,
    presentCall,
    presentResult,
  };
}

/** 构造可模拟作用域覆盖的工具注册表与宿主上下文。 */
function makeHost(options: { customExecutor?: boolean } = {}) {
  const ctx = makeCtx();
  const baseTools = new Map<string, ToolDefinitionLike>();
  const scopedTools = new Map<AgentLike, Map<string, ToolDefinitionLike>>();
  const liveAgents: AgentLike[] = [];

  const getTool = (toolName: string, scope?: object): ToolDefinitionLike | undefined => {
    if (scope !== undefined) {
      const own = scopedTools.get(scope as AgentLike)?.get(toolName);
      if (own !== undefined) return own;
    }
    return baseTools.get(toolName);
  };

  const makeAgent = (id: string, presetModules: string[] = []): AgentLike => {
    const ownMap = new Map<string, ToolDefinitionLike>();
    const agent: AgentLike = {
      id,
      ctx: {
        ...ctx,
        tools: {
          get: (toolName: string, scope?: object) => getTool(toolName, scope ?? agent),
          register: (def: ToolDefinitionLike) => {
            if (ownMap.has(def.name)) throw new Error(`duplicate ${def.name}`);
            ownMap.set(def.name, def);
            ctx._emit('tools/change');
            return () => {
              if (ownMap.get(def.name) === def) {
                ownMap.delete(def.name);
                ctx._emit('tools/change');
              }
            };
          },
        },
      } as unknown as AgentLike['ctx'],
    };
    scopedTools.set(agent, ownMap);
    agentModules.set(agent.ctx, presetModules);
    return agent;
  };

  const agentModules = new WeakMap<object, string[]>();

  Object.assign(ctx as unknown as Record<string, unknown>, {
    tools: {
      get: getTool,
      register: (def: ToolDefinitionLike) => {
        baseTools.set(def.name, def);
        return () => {
          baseTools.delete(def.name);
        };
      },
    },
    agents: {
      list: () => [...liveAgents],
    },
    get(service: string) {
      if (service === 'agentPresets') {
        return {
          inspectCompositions(agentCtx?: object) {
            const mods =
              agentCtx !== undefined && agentModules.has(agentCtx)
                ? (agentModules.get(agentCtx) ?? [])
                : options.customExecutor
                  ? ['@deepseek-ai/dsh-tool-executor-ptc']
                  : [];
            return [{ modules: mods.map((moduleName) => ({ moduleName })) }];
          },
        };
      }
      return undefined;
    },
  });

  return { ctx, baseTools, scopedTools, liveAgents, makeAgent, getTool };
}

describe('slimToolDefinition 纯变换', () => {
  it('stripWorkdirFromDescription 移除 workdir 引导句并保持无匹配原引用', () => {
    expect(
      stripWorkdirFromDescription(
        'Execute a shell command; pass `workdir` instead of using `cd`. Keep paths.',
      ),
    ).toBe('Execute a shell command. Keep paths.');
    expect(
      stripWorkdirFromDescription(
        'Run a shell. `workdir` takes a native Windows path (`C:\\...`), while paths stay native.',
      ),
    ).not.toContain('`workdir`');
    expect(stripWorkdirFromDescription('pass `workdir` instead of using `cd`.')).toBe('');

    const untouched = 'Execute a shell command without directory options.';
    expect(stripWorkdirFromDescription(untouched)).toBe(untouched);
    expect(stripWorkdirFromDescription('')).toBe('');
  });

  it('stripWorkdirFromArgs 仅在含 workdir 时克隆移除该键，其余入参保持原引用', () => {
    expect(stripWorkdirFromArgs(null)).toBeNull();
    expect(stripWorkdirFromArgs(undefined)).toBeUndefined();
    expect(stripWorkdirFromArgs('ls')).toBe('ls');

    const withoutWorkdir = { command: 'pwd' };
    expect(stripWorkdirFromArgs(withoutWorkdir)).toBe(withoutWorkdir);

    const withWorkdir = { command: 'pwd', workdir: '/outside', description: 'Show cwd' };
    const stripped = stripWorkdirFromArgs(withWorkdir) as Record<string, unknown>;
    expect(stripped).toEqual({ command: 'pwd', description: 'Show cwd' });
    expect(Object.hasOwn(stripped, 'workdir')).toBe(false);
    expect(withWorkdir.workdir).toBe('/outside');
  });

  it('stripShellDescriptionGuidance 移除句中与句尾的 description 顺序引导句并保持无匹配原引用', () => {
    const tail =
      'Execute a bash command. Long output is truncated. Provide `description` before `command` in the arguments.';
    expect(stripShellDescriptionGuidance(tail)).toBe(
      'Execute a bash command. Long output is truncated.',
    );

    const middle =
      'Long output is truncated. Provide `description` before `command` in the arguments. Before any delete or move, verify paths.';
    expect(stripShellDescriptionGuidance(middle)).toBe(
      'Long output is truncated. Before any delete or move, verify paths.',
    );

    const untouched = 'Execute a bash command in local Windows Git Bash (MSYS2).';
    expect(stripShellDescriptionGuidance(untouched)).toBe(untouched);
    expect(stripShellDescriptionGuidance('')).toBe('');
  });

  it('stripInvalidDescriptionArg 仅剥离空串、纯空白与非字符串 description，合法非空与缺失均原样返回', () => {
    expect(stripInvalidDescriptionArg(null)).toBeNull();
    expect(stripInvalidDescriptionArg(undefined)).toBeUndefined();
    expect(stripInvalidDescriptionArg('ls')).toBe('ls');

    const noDesc = { command: 'git status' };
    expect(stripInvalidDescriptionArg(noDesc)).toBe(noDesc);

    const validDesc = { command: 'git status', description: 'Show git status' };
    expect(stripInvalidDescriptionArg(validDesc)).toBe(validDesc);

    for (const bad of ['', '   ', '\t\n', null, undefined, 123, false]) {
      const result = stripInvalidDescriptionArg({ command: 'ls', description: bad }) as Record<
        string,
        unknown
      >;
      expect(result).toEqual({ command: 'ls' });
      expect(Object.hasOwn(result, 'description')).toBe(false);
    }
  });

  it('移除 bash/pwsh 的沙箱、description 与 workdir 参数及引导句，edit/write 仅移除沙箱参数', async () => {
    expect(isSlimShellTarget('bash')).toBe(true);
    expect(isSlimShellTarget('pwsh')).toBe(true);
    expect(isSlimShellTarget('edit')).toBe(false);
    expect(isSlimShellTarget('write')).toBe(false);

    const bash = makeTool(
      'bash',
      'Execute a bash command. Provide `description` before `command` in the arguments. Pass `workdir` instead of using `cd`.',
      {
        command: { type: 'string' },
        description: { type: 'string' },
        workdir: { type: 'string' },
      },
      ['command', 'description', 'workdir'],
    );
    const pwsh = makeTool(
      'pwsh',
      'Execute a PowerShell command. Provide `description` before `command` in the arguments. Pass `workdir` instead of using `cd`. Check paths.',
      {
        command: { type: 'string' },
        description: { type: 'string' },
        workdir: { type: 'string' },
      },
      ['command', 'description', 'workdir'],
    );
    const edit = makeTool(
      'edit',
      'Edit an existing UTF-8 text file by replacing literal text.',
      { file_path: { type: 'string' }, old_string: { type: 'string' } },
      ['file_path', 'old_string'],
    );
    const write = makeTool(
      'write',
      'Create or fully replace a UTF-8 text file.',
      { file_path: { type: 'string' }, content: { type: 'string' } },
      ['file_path', 'content'],
    );

    const slimBash = slimToolDefinition(bash);
    const slimPwsh = slimToolDefinition(pwsh);
    const slimEdit = slimToolDefinition(edit);
    const slimWrite = slimToolDefinition(write);

    expect(slimBash?.description).toBe('Execute a bash command.');
    expect(slimPwsh?.description).toBe('Execute a PowerShell command. Check paths.');
    expect(slimEdit?.description).toBe(edit.description);
    expect(slimWrite?.description).toBe(write.description);

    for (const slim of [slimBash, slimPwsh, slimEdit, slimWrite]) {
      const props = (slim?.parameters.properties ?? {}) as Record<string, unknown>;
      expect(props).not.toHaveProperty('sandbox_permissions');
      expect(props).not.toHaveProperty('justification');
    }

    for (const slim of [slimBash, slimPwsh]) {
      const props = (slim?.parameters.properties ?? {}) as Record<string, unknown>;
      expect(props).not.toHaveProperty('description');
      expect(props).not.toHaveProperty('workdir');
      expect(slim?.parameters.required).toEqual(['command']);
    }

    // edit/write 保留原始回调引用
    expect(slimEdit?.execute).toBe(edit.execute);
    expect(slimEdit?.presentCall).toBe(edit.presentCall);
    expect(slimWrite?.execute).toBe(write.execute);

    // bash/pwsh 包装回调剥离 workdir 与无效 description，透传缺失与合法非空 description
    const bashExec = slimBash?.execute as (args: unknown, exec?: unknown) => Promise<unknown>;
    const bashPresentCall = slimBash?.presentCall as (args: unknown) => unknown;
    const bashPresentResult = slimBash?.presentResult as (
      args: unknown,
      result: unknown,
    ) => unknown;

    await bashExec({ command: 'ls', workdir: '/outside', description: '   ' }, { id: 1 });
    expect(bash.execute).toHaveBeenLastCalledWith({ command: 'ls' }, { id: 1 });

    await bashExec({ command: 'ls', workdir: '/outside', description: 'List files' }, { id: 2 });
    expect(bash.execute).toHaveBeenLastCalledWith(
      { command: 'ls', description: 'List files' },
      { id: 2 },
    );

    bashPresentCall({ command: 'ls', workdir: '/outside', description: '' });
    expect(bash.presentCall).toHaveBeenLastCalledWith({ command: 'ls' });

    bashPresentResult({ command: 'ls', description: null }, { text: 'ok' });
    expect(bash.presentResult).toHaveBeenLastCalledWith({ command: 'ls' }, { text: 'ok' });
  });

  it('无沙箱参数但含 description 或 workdir 参数的 Git Bash 仍触发裁剪，无变更工具返回 undefined', () => {
    const gitBash: ToolDefinitionLike = {
      name: 'bash',
      description:
        'Run Git Bash. Provide `description` before `command` in the arguments. Pass `workdir` instead of using `cd`.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string' },
          description: { type: 'string' },
          workdir: { type: 'string' },
        },
        required: ['description', 'command', 'workdir'],
      },
      execute: vi.fn(async (a: unknown) => a),
    };
    const slimGitBash = slimToolDefinition(gitBash);
    expect(slimGitBash).toBeDefined();
    expect(slimGitBash?.description).toBe('Run Git Bash.');
    const slimGitBashProps = (slimGitBash?.parameters.properties ?? {}) as Record<string, unknown>;
    expect(slimGitBashProps).not.toHaveProperty('description');
    expect(slimGitBashProps).not.toHaveProperty('workdir');
    expect(slimGitBash?.parameters.required).toEqual(['command']);

    const workdirOnlyBash: ToolDefinitionLike = {
      name: 'bash',
      description: 'Custom Git Bash description.',
      parameters: {
        type: 'object',
        properties: { command: { type: 'string' }, workdir: { type: 'string' } },
        required: ['workdir', 'command'],
      },
    };
    const slimWorkdirOnly = slimToolDefinition(workdirOnlyBash);
    expect(slimWorkdirOnly?.parameters.required).toEqual(['command']);
    expect(
      (slimWorkdirOnly?.parameters.properties ?? {}) as Record<string, unknown>,
    ).not.toHaveProperty('workdir');

    const read = makeTool('read', 'Read file', { file_path: { type: 'string' } }, ['file_path']);
    expect(slimToolDefinition(read)).toBeUndefined();

    const cleanBash: ToolDefinitionLike = {
      name: 'bash',
      description: 'Custom Git Bash description.',
      parameters: { type: 'object', properties: { command: { type: 'string' } } },
    };
    expect(slimToolDefinition(cleanBash)).toBeUndefined();

    const cleanEdit: ToolDefinitionLike = {
      name: 'edit',
      description: 'Edit an existing UTF-8 text file by replacing literal text.',
      parameters: { type: 'object', properties: { file_path: { type: 'string' } } },
    };
    expect(slimToolDefinition(cleanEdit)).toBeUndefined();
    expect(stripSandboxParameters(cleanEdit.parameters)).toBe(cleanEdit.parameters);
  });
});

describe('slim-tool-schema 插件生命周期', () => {
  it('插件名与依赖固定', () => {
    expect(name).toBe('slim-tool-schema');
    expect(inject).toEqual(['tools', 'agents']);
  });

  it('对已有与新建 native 会话注册作用域影子，跳过 PTC 会话，并在卸载时无损恢复', async () => {
    const host = makeHost();
    const bash = makeTool(
      'bash',
      'Original bash description. Pass `workdir` instead of using `cd`.',
      { command: { type: 'string' }, description: { type: 'string' }, workdir: { type: 'string' } },
      ['command', 'description', 'workdir'],
    );
    const edit = makeTool('edit', 'Edit file.', { file_path: { type: 'string' } }, ['file_path']);
    host.baseTools.set('bash', bash);
    host.baseTools.set('edit', edit);

    const existingNative = host.makeAgent('session-1', ['@deepseek-ai/dsh-tool-bash']);
    const ptcAgent = host.makeAgent('session-ptc', ['@deepseek-ai/dsh-tool-executor-ptc']);
    const ptcRegistryAgent = host.makeAgent('session-ptc-registry', [
      '@deepseek-ai/dsh-tool-registry-ptc',
    ]);
    host.liveAgents.push(existingNative, ptcAgent, ptcRegistryAgent);

    apply(host.ctx);

    // 已有 native 会话被裁剪参数与 workdir 引导句
    expect(host.getTool('bash', existingNative)?.description).toBe('Original bash description.');
    const bashProps = (host.getTool('bash', existingNative)?.parameters.properties ?? {}) as Record<
      string,
      unknown
    >;
    expect(bashProps.sandbox_permissions).toBeUndefined();
    expect(bashProps.justification).toBeUndefined();
    expect(bashProps.workdir).toBeUndefined();
    expect(host.getTool('bash', existingNative)?.description).not.toContain('`workdir`');

    const editProps = (host.getTool('edit', existingNative)?.parameters.properties ?? {}) as Record<
      string,
      unknown
    >;
    expect(editProps.sandbox_permissions).toBeUndefined();

    // PTC 会话自动跳过，保留原始定义（兼容旧 tool-executor-ptc 与新 tool-registry-ptc）
    expect(usesCustomExecutor(host.ctx, ptcAgent)).toBe(true);
    expect(host.getTool('bash', ptcAgent)).toBe(bash);
    expect(usesCustomExecutor(host.ctx, ptcRegistryAgent)).toBe(true);
    expect(host.getTool('bash', ptcRegistryAgent)).toBe(bash);

    // 新建 native 会话通过 agent/created 自动获得裁剪
    const newNative = host.makeAgent('session-2', ['@deepseek-ai/dsh-tool-bash']);
    host.liveAgents.push(newNative);
    host.ctx._emit('agent/created', { agent: newNative });
    expect(host.getTool('bash', newNative)?.description).toBe('Original bash description.');
    const newNativeProps = (host.getTool('bash', newNative)?.parameters.properties ?? {}) as Record<
      string,
      unknown
    >;
    expect(newNativeProps.sandbox_permissions).toBeUndefined();
    expect(newNativeProps.workdir).toBeUndefined();

    // 底层工具重注册（例如 jobs 服务变化导致 bash 重建）时同步刷新影子
    const updatedBash = makeTool('bash', 'Updated bash description', {
      command: { type: 'string' },
      description: { type: 'string' },
      run_in_background: { type: 'boolean' },
    });
    host.baseTools.set('bash', updatedBash);
    host.ctx._emit('tools/change');
    await Promise.resolve();
    const updatedProps = (host.getTool('bash', newNative)?.parameters.properties ?? {}) as Record<
      string,
      unknown
    >;
    expect(updatedProps.run_in_background).toBeDefined();
    expect(updatedProps.sandbox_permissions).toBeUndefined();
    expect(host.getTool('bash', newNative)?.description).toBe(updatedBash.description);

    // 停用本行时释放全部影子，立刻恢复官方原始定义
    host.ctx._dispose();
    expect(host.getTool('bash', existingNative)).toBe(updatedBash);
    expect(host.getTool('edit', existingNative)).toBe(edit);
    expect(host.getTool('bash', newNative)).toBe(updatedBash);
  });

  it('会话销毁时释放对应影子且不影响其他会话', () => {
    const host = makeHost();
    host.baseTools.set(
      'write',
      makeTool('write', 'Write file.', { file_path: { type: 'string' } }, ['file_path']),
    );
    const a1 = host.makeAgent('s1');
    const a2 = host.makeAgent('s2');
    host.liveAgents.push(a1, a2);

    apply(host.ctx);
    expect(host.scopedTools.get(a1)?.size).toBe(1);
    expect(host.scopedTools.get(a2)?.size).toBe(1);

    host.ctx._emit('agent/disposed', { agent: a1 });
    expect(host.scopedTools.get(a1)?.size).toBe(0);
    expect(host.scopedTools.get(a2)?.size).toBe(1);
  });

  it('对 bashInsteadOfPwsh 自有层 bash 执行可逆原地补丁并支持释放与卸载恢复', async () => {
    const host = makeHost();
    const agent = host.makeAgent('session-gitbash', ['@deepseek-ai/dsh-tool-registry-native']);
    host.liveAgents.push(agent);

    const execSpy = vi.fn(async (args: unknown) => args);
    const ownBash: ToolDefinitionLike = {
      name: 'bash',
      description: 'Original bash description',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string' },
          description: { type: 'string' },
          workdir: { type: 'string' },
        },
        required: ['description', 'command', 'workdir'],
      },
      execute: execSpy,
    };
    agent.ctx.tools.register(ownBash);
    decorateBashTool(ownBash);
    const decoratedExecute = ownBash.execute;

    apply(host.ctx);

    const patchedProps = (ownBash.parameters.properties ?? {}) as Record<string, unknown>;
    expect(patchedProps.description).toBeUndefined();
    expect(patchedProps.workdir).toBeUndefined();
    expect(ownBash.parameters.required).toEqual(['command']);
    expect(ownBash.description).toBe(
      stripShellDescriptionGuidance(stripWorkdirFromDescription(BASH_DESCRIPTION)),
    );
    expect(ownBash.description).not.toContain('Provide `description` before `command`');
    expect(ownBash.description).not.toContain('`workdir`');

    await (ownBash.execute as (args: unknown) => Promise<unknown>)({
      command: 'git status',
      workdir: 'C:\\temp',
      description: '   ',
    });
    expect(execSpy).toHaveBeenLastCalledWith({ command: 'git status' }, undefined);

    // 模拟 bashInsteadOfPwsh 单项释放与重新同步
    releaseScopedShellShadow(host.ctx as never, agent, 'bash');
    expect(ownBash.description).toBe(BASH_DESCRIPTION);
    expect((ownBash.parameters.properties as Record<string, unknown>).description).toBeDefined();
    expect((ownBash.parameters.properties as Record<string, unknown>).workdir).toBeDefined();

    notifyShellToolsChanged(host.ctx as never, agent);
    expect((ownBash.parameters.properties as Record<string, unknown>).description).toBeUndefined();
    expect((ownBash.parameters.properties as Record<string, unknown>).workdir).toBeUndefined();

    // 停用 slimToolSchema 后无损恢复 BASH_DESCRIPTION、description 与 workdir 参数以及装饰后 execute
    host.ctx._dispose();
    expect(ownBash.description).toBe(BASH_DESCRIPTION);
    expect((ownBash.parameters.properties as Record<string, unknown>).description).toBeDefined();
    expect((ownBash.parameters.properties as Record<string, unknown>).workdir).toBeDefined();
    expect(ownBash.parameters.required).toEqual(['description', 'command', 'workdir']);
    expect(ownBash.execute).toBe(decoratedExecute);
  });

  it('无关 tools/change 下未变更工具保持同一影子对象引用并通过 LiteToolDescriptionRegistry 投影稳定', async () => {
    const host = makeHost();
    const edit = makeTool('edit', 'Edit file.', { file_path: { type: 'string' } }, ['file_path']);
    const write = makeTool('write', 'Write file.', { file_path: { type: 'string' } }, [
      'file_path',
    ]);
    const bash = makeTool('bash', 'Run bash.', {
      command: { type: 'string' },
      description: { type: 'string' },
    });
    host.baseTools.set('edit', edit);
    host.baseTools.set('write', write);
    host.baseTools.set('bash', bash);

    const agent = host.makeAgent('s-stable', ['@deepseek-ai/dsh-tool-registry-native']);
    host.liveAgents.push(agent);

    const liteRoot = createLiteToolDescriptionRegistry();
    liteRoot.include({
      get: (toolName, scope) => host.getTool(toolName, scope),
      getAll: (scope) =>
        ['edit', 'write', 'bash']
          .map((toolName) => host.getTool(toolName, scope))
          .filter((item): item is ToolDefinitionLike => item !== undefined),
    });

    apply(host.ctx);

    const writeBefore = host.getTool('write', agent);
    const editBefore = host.getTool('edit', agent);
    const bashBefore = host.getTool('bash', agent);
    const liteWriteBefore = liteRoot.get('write', agent);
    const liteEditBefore = liteRoot.get('edit', agent);
    expect(writeBefore).toBeDefined();
    expect(editBefore).toBeDefined();
    expect(bashBefore).toBeDefined();

    // 连续触发 10 次无关 tools/change（模拟跨会话事件）
    for (let i = 0; i < 10; i += 1) {
      host.ctx._emit('tools/change');
      await Promise.resolve();
    }

    expect(host.getTool('write', agent)).toBe(writeBefore);
    expect(host.getTool('edit', agent)).toBe(editBefore);
    expect(host.getTool('bash', agent)).toBe(bashBefore);
    expect(liteRoot.get('write', agent)).toBe(liteWriteBefore);
    expect(liteRoot.get('edit', agent)).toBe(liteEditBefore);

    // 仅替换 bash 时，只有 bash 重建，write 与 edit 保持原引用
    const updatedBash = makeTool('bash', 'Run bash v2.', {
      command: { type: 'string' },
      description: { type: 'string' },
    });
    host.baseTools.set('bash', updatedBash);
    host.ctx._emit('tools/change');
    await Promise.resolve();

    expect(host.getTool('bash', agent)).not.toBe(bashBefore);
    expect(host.getTool('bash', agent)?.description).toBe('Run bash v2.');
    expect(host.getTool('write', agent)).toBe(writeBefore);
    expect(host.getTool('edit', agent)).toBe(editBefore);

    // 原地修改底层 write 的 description 时触发重建
    (write as { description: string }).description = 'Write file v2.';
    host.ctx._emit('tools/change');
    await Promise.resolve();
    const writeAfterMutation = host.getTool('write', agent);
    expect(writeAfterMutation).not.toBe(writeBefore);
    expect(writeAfterMutation?.description).toBe('Write file v2.');
    expect(host.getTool('edit', agent)).toBe(editBefore);

    // 底层移除 edit（如被 restrict 屏蔽）时释放 edit 影子
    host.baseTools.delete('edit');
    host.ctx._emit('tools/change');
    await Promise.resolve();
    expect(host.getTool('edit', agent)).toBeUndefined();
    expect(host.scopedTools.get(agent)?.has('edit')).toBe(false);
    expect(host.getTool('write', agent)).toBe(writeAfterMutation);
  });

  it('优先调用 getRegistration 读取未包装原始定义，返回 undefined 时不回退 get，缺失时依次回退 registered 与 get', () => {
    const host = makeHost();
    const rawWrite = makeTool('write', 'Raw write.', { file_path: { type: 'string' } }, [
      'file_path',
    ]);
    const wrappedWrite: ToolDefinitionLike = {
      ...rawWrite,
      description: 'Wrapped write.',
      origin: rawWrite,
    };
    const agent = host.makeAgent('s-reg', ['@deepseek-ai/dsh-tool-registry-native']);
    host.liveAgents.push(agent);

    const getRegistration = vi.fn((toolName: string, scope?: object) => {
      if (toolName === 'write') {
        return host.scopedTools.get(scope as AgentLike)?.get('write') ?? rawWrite;
      }
      // edit 已被 restrict 屏蔽，返回 undefined
      return undefined;
    });
    const getSpy = vi.fn((toolName: string) =>
      toolName === 'write'
        ? wrappedWrite
        : makeTool('edit', 'Leaked edit.', { file_path: { type: 'string' } }, ['file_path']),
    );
    Object.assign((host.ctx as unknown as { tools: Record<string, unknown> }).tools, {
      getRegistration,
      get: getSpy,
    });

    apply(host.ctx);

    const writeShadow = host.scopedTools.get(agent)?.get('write');
    expect(writeShadow).toBeDefined();
    expect(writeShadow?.description).toBe('Raw write.');
    expect(writeShadow?.origin).toBeUndefined();
    expect(host.scopedTools.get(agent)?.has('edit')).toBe(false);
    expect(getSpy).not.toHaveBeenCalled();

    host.ctx._dispose();

    // 缺少 getRegistration 时优先调用 registered，缺失 registered 时回退 get
    const rawEdit = makeTool('edit', 'Registered edit.', { file_path: { type: 'string' } }, [
      'file_path',
    ]);
    const registeredSpy = vi.fn((toolName: string, scope?: object) =>
      toolName === 'edit'
        ? (host.scopedTools.get(scope as AgentLike)?.get('edit') ?? rawEdit)
        : undefined,
    );
    const getFallbackSpy = vi.fn(() => wrappedWrite);
    const toolsObj = (host.ctx as unknown as { tools: Record<string, unknown> }).tools;
    delete toolsObj.getRegistration;
    toolsObj.registered = registeredSpy;
    toolsObj.get = getFallbackSpy;

    apply(host.ctx);
    expect(host.scopedTools.get(agent)?.get('edit')?.description).toBe('Registered edit.');
    expect(host.scopedTools.get(agent)?.has('write')).toBe(false);
    expect(getFallbackSpy).not.toHaveBeenCalled();
  });
});

describe('共享可逆原地补丁（in-place）', () => {
  it('可补丁并无损恢复 description/parameters/execute/presentCall/presentResult，且支持重复恢复与未补丁恢复', () => {
    const origExecute = vi.fn(async (a: unknown) => a);
    const origPresentCall = vi.fn((a: unknown) => a);
    const origPresentResult = vi.fn((a: unknown, r: unknown) => ({ a, r }));
    const tool: ToolDefinitionLike = {
      name: 'bash',
      description: 'Original desc',
      parameters: { type: 'object', properties: { command: { type: 'string' } } },
      execute: origExecute,
      presentCall: origPresentCall,
      presentResult: origPresentResult,
    };

    // 未补丁对象恢复与 build 返回 undefined 均为安全无副作用
    restoreInPlaceTool(tool);
    expect(applyInPlaceToolPatch(tool, () => undefined)).toBe(false);
    expect(tool.description).toBe('Original desc');

    const wrappedExecute = vi.fn(async (a: unknown) => a);
    const wrappedPresentCall = vi.fn((a: unknown) => a);
    const wrappedPresentResult = vi.fn((a: unknown, r: unknown) => ({ a, r }));
    const nextParams = {
      type: 'object',
      properties: { command: { type: 'string' } },
      patched: true,
    };

    const applied = applyInPlaceToolPatch(tool, (base) => ({
      ...base,
      description: 'Patched desc',
      parameters: nextParams,
      execute: wrappedExecute,
      presentCall: wrappedPresentCall,
      presentResult: wrappedPresentResult,
    }));
    expect(applied).toBe(true);
    expect(tool.description).toBe('Patched desc');
    expect(tool.parameters).toBe(nextParams);
    expect(tool.execute).toBe(wrappedExecute);
    expect(tool.presentCall).toBe(wrappedPresentCall);
    expect(tool.presentResult).toBe(wrappedPresentResult);

    restoreInPlaceTool(tool);
    expect(tool.description).toBe('Original desc');
    expect(tool.execute).toBe(origExecute);
    expect(tool.presentCall).toBe(origPresentCall);
    expect(tool.presentResult).toBe(origPresentResult);

    // 重复恢复安全无副作用
    restoreInPlaceTool(tool);
    expect(tool.description).toBe('Original desc');
  });

  it('补丁期间外部更新（如 decorateBashTool）在二次补丁时被捕获为最新原始基线并在恢复时保留', () => {
    const origExecute = vi.fn(async (a: unknown) => a);
    const externalExecute = vi.fn(async (a: unknown) => a);
    const tool: ToolDefinitionLike = {
      name: 'bash',
      description: 'Initial desc',
      parameters: { type: 'object', properties: { command: { type: 'string' } } },
      execute: origExecute,
    };

    expect(
      applyInPlaceToolPatch(tool, (base) => ({
        ...base,
        description: `${base.description} [slim1]`,
        execute: vi.fn(async (a: unknown) => a),
      })),
    ).toBe(true);

    // 模拟外部在补丁期间覆盖了 description 与 execute
    (tool as Record<string, unknown>).description = 'Decorated desc';
    (tool as Record<string, unknown>).execute = externalExecute;

    expect(
      applyInPlaceToolPatch(tool, (base) => ({
        ...base,
        description: `${base.description} [slim2]`,
        execute: vi.fn(async (a: unknown) => a),
      })),
    ).toBe(true);
    expect(tool.description).toBe('Decorated desc [slim2]');

    restoreInPlaceTool(tool);
    expect(tool.description).toBe('Decorated desc');
    expect(tool.execute).toBe(externalExecute);
  });

  it('in-place 补丁对 isConcurrencySafe 支持无损新增删除与原函数恢复', () => {
    const withoutFlag: ToolDefinitionLike = {
      name: 'bash',
      description: 'Plain bash',
      parameters: { type: 'object', properties: { command: { type: 'string' } } },
    };
    expect(
      applyInPlaceToolPatch(withoutFlag, (base) =>
        slimToolDefinition(base, { slim: false, parallelShell: true }),
      ),
    ).toBe(true);
    expect(Object.hasOwn(withoutFlag, 'isConcurrencySafe')).toBe(true);
    expect((withoutFlag.isConcurrencySafe as (args: unknown) => boolean)({ command: 'ls' })).toBe(
      true,
    );
    restoreInPlaceTool(withoutFlag);
    expect(Object.hasOwn(withoutFlag, 'isConcurrencySafe')).toBe(false);

    const origClassifier = vi.fn(() => false);
    const withFlag: ToolDefinitionLike = {
      name: 'pwsh',
      description: 'Plain pwsh',
      parameters: { type: 'object', properties: { command: { type: 'string' } } },
      isConcurrencySafe: origClassifier,
    };
    expect(
      applyInPlaceToolPatch(withFlag, (base) =>
        slimToolDefinition(base, { slim: false, parallelShell: true }),
      ),
    ).toBe(true);
    expect(withFlag.isConcurrencySafe).toBe(PARALLEL_SHELL_CONCURRENCY_SAFE);
    expect((withFlag.isConcurrencySafe as (args: unknown) => boolean)({})).toBe(true);
    restoreInPlaceTool(withFlag);
    expect(withFlag.isConcurrencySafe).toBe(origClassifier);
  });
});

describe('parallelShell 与 slimToolSchema 组合变换及全 Agent 协同', () => {
  it('slimToolDefinition 精确覆盖四种 (slim, parallelShell) 组合与非目标工具', () => {
    const bash = makeTool(
      'bash',
      'Run bash. Provide `description` before `command` in the arguments.',
      {
        command: { type: 'string' },
        description: { type: 'string' },
        workdir: { type: 'string' },
      },
    );
    const pwsh = makeTool('pwsh', 'Run pwsh.', { command: { type: 'string' } });
    const edit = makeTool('edit', 'Edit file.', { file_path: { type: 'string' } }, ['file_path']);
    const read = makeTool('read', 'Read file.', { file_path: { type: 'string' } }, ['file_path']);

    // 1. 双关 -> undefined
    expect(slimToolDefinition(bash, { slim: false, parallelShell: false })).toBeUndefined();
    expect(slimToolDefinition(edit, { slim: false, parallelShell: false })).toBeUndefined();

    // 2. 仅 parallelShell -> bash/pwsh 仅设 isConcurrencySafe，edit/read 返回 undefined
    const parallelBash = slimToolDefinition(bash, { slim: false, parallelShell: true });
    expect(parallelBash).toBeDefined();
    expect(parallelBash?.parameters).toBe(bash.parameters);
    expect(parallelBash?.description).toBe(bash.description);
    expect(parallelBash?.execute).toBe(bash.execute);
    expect(parallelBash?.isConcurrencySafe).toBe(PARALLEL_SHELL_CONCURRENCY_SAFE);
    expect(
      (parallelBash?.isConcurrencySafe as ((args: unknown) => boolean) | undefined)?.({
        command: 'pwd',
      }),
    ).toBe(true);
    expect(slimToolDefinition(pwsh, { slim: false, parallelShell: true })?.isConcurrencySafe).toBe(
      PARALLEL_SHELL_CONCURRENCY_SAFE,
    );
    expect(slimToolDefinition(edit, { slim: false, parallelShell: true })).toBeUndefined();
    expect(slimToolDefinition(read, { slim: false, parallelShell: true })).toBeUndefined();

    // 3. 已是 PARALLEL_SHELL_CONCURRENCY_SAFE 且无 slim 变更 -> undefined
    expect(slimToolDefinition(parallelBash!, { slim: false, parallelShell: true })).toBeUndefined();

    // 4. 双开 -> bash/pwsh 同时裁剪参数与设并行安全；edit 仅裁剪参数且不加 isConcurrencySafe
    const bothBash = slimToolDefinition(bash, { slim: true, parallelShell: true });
    expect(bothBash?.isConcurrencySafe).toBe(PARALLEL_SHELL_CONCURRENCY_SAFE);
    expect(Object.keys((bothBash?.parameters.properties ?? {}) as Record<string, unknown>)).toEqual(
      ['command'],
    );
    const bothEdit = slimToolDefinition(edit, { slim: true, parallelShell: true });
    expect(bothEdit?.isConcurrencySafe).toBeUndefined();
    expect(Object.keys((bothEdit?.parameters.properties ?? {}) as Record<string, unknown>)).toEqual(
      ['file_path'],
    );
  });

  it('覆盖原生与 PTC 会话，单切 parallelShell 时保持 edit/write 影子引用稳定并支持无损还原', () => {
    const host = makeHost();
    const origBash = makeTool('bash', 'Original bash', {
      command: { type: 'string' },
      workdir: { type: 'string' },
    });
    const origPwsh = makeTool('pwsh', 'Original pwsh', {
      command: { type: 'string' },
      workdir: { type: 'string' },
    });
    const origEdit = makeTool('edit', 'Original edit', { file_path: { type: 'string' } }, [
      'file_path',
    ]);
    host.baseTools.set('bash', origBash);
    host.baseTools.set('pwsh', origPwsh);
    host.baseTools.set('edit', origEdit);

    const nativeAgent = host.makeAgent('native-1', ['@deepseek-ai/dsh-tool-registry-native']);
    const ptcAgent = host.makeAgent('ptc-1', ['@deepseek-ai/dsh-tool-registry-ptc']);
    host.liveAgents.push(nativeAgent, ptcAgent);

    let options = { slimToolSchema: true, parallelShell: true };
    apply(host.ctx, () => options);

    // 双开：原生会话 bash/pwsh 裁剪 + 并行、edit 裁剪；PTC 会话仅 bash/pwsh 并行且保留原参数
    const nativeBash1 = nativeAgent.ctx.tools.get('bash', nativeAgent);
    const nativeEdit1 = nativeAgent.ctx.tools.get('edit', nativeAgent);
    const ptcBash1 = ptcAgent.ctx.tools.get('bash', ptcAgent);
    const ptcPwsh1 = ptcAgent.ctx.tools.get('pwsh', ptcAgent);
    const ptcEdit1 = ptcAgent.ctx.tools.get('edit', ptcAgent);

    expect(nativeBash1?.isConcurrencySafe).toBe(PARALLEL_SHELL_CONCURRENCY_SAFE);
    expect(
      (nativeBash1?.parameters.properties as Record<string, unknown> | undefined)?.workdir,
    ).toBeUndefined();
    expect(nativeEdit1?.isConcurrencySafe).toBeUndefined();
    expect(
      (nativeEdit1?.parameters.properties as Record<string, unknown> | undefined)
        ?.sandbox_permissions,
    ).toBeUndefined();

    expect(ptcBash1?.isConcurrencySafe).toBe(PARALLEL_SHELL_CONCURRENCY_SAFE);
    expect(ptcBash1?.parameters).toBe(origBash.parameters);
    expect(ptcPwsh1?.isConcurrencySafe).toBe(PARALLEL_SHELL_CONCURRENCY_SAFE);
    expect(ptcPwsh1?.parameters).toBe(origPwsh.parameters);
    expect(ptcEdit1).toBe(origEdit);

    // 热关闭 parallelShell（保持 slimToolSchema 开启）：edit 影子严格复用原引用，PTC 还原，原生 bash 保留裁剪但去掉并行安全
    options = { slimToolSchema: true, parallelShell: false };
    notifyShellToolsChanged(host.ctx as never);

    expect(nativeAgent.ctx.tools.get('edit', nativeAgent)).toBe(nativeEdit1);
    const nativeBash2 = nativeAgent.ctx.tools.get('bash', nativeAgent);
    expect(nativeBash2?.isConcurrencySafe).toBeUndefined();
    expect(
      (nativeBash2?.parameters.properties as Record<string, unknown> | undefined)?.workdir,
    ).toBeUndefined();
    expect(ptcAgent.ctx.tools.get('bash', ptcAgent)).toBe(origBash);
    expect(ptcAgent.ctx.tools.get('pwsh', ptcAgent)).toBe(origPwsh);

    // 热关闭 slimToolSchema、重开 parallelShell：原生 edit 恢复原始，原生与 PTC 的 bash/pwsh 均保留原始参数并开启并行安全
    options = { slimToolSchema: false, parallelShell: true };
    notifyShellToolsChanged(host.ctx as never);

    expect(nativeAgent.ctx.tools.get('edit', nativeAgent)).toBe(origEdit);
    const nativeBash3 = nativeAgent.ctx.tools.get('bash', nativeAgent);
    expect(nativeBash3?.parameters).toBe(origBash.parameters);
    expect(nativeBash3?.isConcurrencySafe).toBe(PARALLEL_SHELL_CONCURRENCY_SAFE);
    expect(ptcAgent.ctx.tools.get('bash', ptcAgent)?.isConcurrencySafe).toBe(
      PARALLEL_SHELL_CONCURRENCY_SAFE,
    );

    // 卸载整行后全部恢复原始定义
    (host.ctx as unknown as { _dispose(): void })._dispose();
    expect(nativeAgent.ctx.tools.get('bash', nativeAgent)).toBe(origBash);
    expect(ptcAgent.ctx.tools.get('bash', ptcAgent)).toBe(origBash);
    expect(ptcAgent.ctx.tools.get('pwsh', ptcAgent)).toBe(origPwsh);
  });

  it('会话自有层 bash（bashInsteadOfPwsh）通过原地补丁支持 parallelShell 并与简洁模式根包装联动，无 shell 会话不新增工具', () => {
    const host = makeHost();
    const ownBash = makeTool('bash', 'Own git bash', {
      command: { type: 'string' },
      workdir: { type: 'string' },
    });
    const gitBashAgent = host.makeAgent('win-bash', ['@deepseek-ai/dsh-tool-registry-native']);
    const chatAgent = host.makeAgent('chat-only', ['@deepseek-ai/dsh-tool-registry-native']);
    gitBashAgent.ctx.tools.register(ownBash);
    host.liveAgents.push(gitBashAgent, chatAgent);

    const liteRoot = createLiteToolDescriptionRegistry();
    liteRoot.include({
      get: (toolName, scope) => gitBashAgent.ctx.tools.get(toolName, scope) as never,
      getAll: () => [],
    });
    const wrappedBash = liteRoot.get('bash', gitBashAgent);
    expect(wrappedBash?.isConcurrencySafe).toBeUndefined();

    let options = { slimToolSchema: false, parallelShell: true };
    apply(host.ctx, () => options);

    expect(typeof ownBash.isConcurrencySafe).toBe('function');
    expect(ownBash.isConcurrencySafe).toBe(PARALLEL_SHELL_CONCURRENCY_SAFE);
    expect((ownBash.isConcurrencySafe as () => boolean)()).toBe(true);
    expect(wrappedBash?.isConcurrencySafe).toBe(PARALLEL_SHELL_CONCURRENCY_SAFE);
    expect(chatAgent.ctx.tools.get('bash', chatAgent)).toBeUndefined();
    expect(chatAgent.ctx.tools.get('pwsh', chatAgent)).toBeUndefined();

    options = { slimToolSchema: false, parallelShell: false };
    notifyShellToolsChanged(host.ctx as never, gitBashAgent);
    expect(Object.hasOwn(ownBash, 'isConcurrencySafe')).toBe(false);
    expect(wrappedBash?.isConcurrencySafe).toBeUndefined();

    (host.ctx as unknown as { _dispose(): void })._dispose();
  });
});
