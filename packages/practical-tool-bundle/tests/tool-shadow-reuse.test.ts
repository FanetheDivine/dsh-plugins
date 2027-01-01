// 共享工具影子复用纯逻辑测试：底层注册解析优先级、源快照字段比对与配置键复用判定。
import { describe, expect, it, vi } from 'vitest';

import {
  canReuseToolShadow,
  captureToolShadowSource,
  isSameToolShadowSource,
  resolveToolRegistration,
  type StableToolShadowEntry,
  type ToolRegistrationLookupLike,
} from '../src/tool-shadow-reuse.ts';

interface FakeTool {
  readonly name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute?: (args: unknown) => Promise<unknown>;
  presentCall?: (args: unknown) => unknown;
  presentResult?: (args: unknown, result: unknown) => unknown;
  output?: { render: (args: unknown, value: unknown) => unknown };
  isConcurrencySafe?: (args: unknown) => boolean;
}

function makeTool(name = 'write'): FakeTool {
  return {
    name,
    description: `Desc for ${name}`,
    parameters: { type: 'object', properties: { file_path: { type: 'string' } } },
    execute: vi.fn(async (args: unknown) => args),
    presentCall: vi.fn((args: unknown) => args),
    presentResult: vi.fn((args: unknown, result: unknown) => ({ args, result })),
    output: { render: vi.fn((_args: unknown, value: unknown) => value) },
    isConcurrencySafe: vi.fn(() => false),
  };
}

describe('resolveToolRegistration 底层定义解析', () => {
  it('优先调用 getRegistration，不再调用 registered 与 get', () => {
    const raw = makeTool('write');
    const wrapped = makeTool('write');
    const getRegistration = vi.fn(() => raw);
    const registered = vi.fn(() => wrapped);
    const get = vi.fn(() => wrapped);
    const scope = { id: 'agent-1' };
    const tools: ToolRegistrationLookupLike<FakeTool> = { getRegistration, registered, get };

    expect(resolveToolRegistration(tools, 'write', scope)).toBe(raw);
    expect(getRegistration).toHaveBeenCalledWith('write', scope);
    expect(registered).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });

  it('getRegistration 返回 undefined 时直接返回 undefined，不回退 registered 或 get', () => {
    const wrapped = makeTool('edit');
    const getRegistration = vi.fn(() => undefined);
    const registered = vi.fn(() => wrapped);
    const get = vi.fn(() => wrapped);
    const tools: ToolRegistrationLookupLike<FakeTool> = { getRegistration, registered, get };

    expect(resolveToolRegistration(tools, 'edit', { id: 'a1' })).toBeUndefined();
    expect(registered).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });

  it('缺少 getRegistration 时优先调用 registered，且返回 undefined 时不回退 get', () => {
    const raw = makeTool('job_output');
    const registeredHit = vi.fn(() => raw);
    const get1 = vi.fn(() => makeTool('job_output'));
    expect(
      resolveToolRegistration({ registered: registeredHit, get: get1 }, 'job_output', { id: 'a1' }),
    ).toBe(raw);
    expect(get1).not.toHaveBeenCalled();

    const registeredMiss = vi.fn(() => undefined);
    const get2 = vi.fn(() => makeTool('job_output'));
    expect(
      resolveToolRegistration({ registered: registeredMiss, get: get2 }, 'job_output', {
        id: 'a1',
      }),
    ).toBeUndefined();
    expect(get2).not.toHaveBeenCalled();
  });

  it('仅提供 get 时正常回退到 get', () => {
    const raw = makeTool('bash');
    const get = vi.fn(() => raw);
    const scope = { id: 'a2' };

    expect(resolveToolRegistration({ get }, 'bash', scope)).toBe(raw);
    expect(get).toHaveBeenCalledWith('bash', scope);
  });
});

describe('captureToolShadowSource / isSameToolShadowSource / canReuseToolShadow', () => {
  it('同一源对象且核心字段引用不变时判定为可复用', () => {
    const source = makeTool('write');
    const shadow = { ...source, parameters: { type: 'object', properties: {} } };
    const entry: StableToolShadowEntry<FakeTool, boolean> = {
      snapshot: captureToolShadowSource(source),
      optionsKey: true,
      shadow,
      dispose: vi.fn(),
    };

    expect(isSameToolShadowSource(entry.snapshot, source)).toBe(true);
    expect(canReuseToolShadow(entry, source, true)).toBe(true);
  });

  it('源对象被替换、任一核心字段原地变更或 optionsKey 不一致时判定不可复用', () => {
    const source = makeTool('bash');
    const entry: StableToolShadowEntry<FakeTool, boolean> = {
      snapshot: captureToolShadowSource(source),
      optionsKey: true,
      shadow: { ...source },
      dispose: vi.fn(),
    };

    // 1. 源对象替换（即使字段值相同）
    expect(canReuseToolShadow(entry, { ...source }, true)).toBe(false);
    // 2. optionsKey 变化
    expect(canReuseToolShadow(entry, source, false)).toBe(false);
    // 3. entry 或 current 缺失
    expect(canReuseToolShadow(undefined, source, true)).toBe(false);
    expect(canReuseToolShadow(entry, undefined, true)).toBe(false);

    // 4. 逐一原地变更核心字段，每项变更均须判定不可复用
    for (const field of [
      'description',
      'parameters',
      'execute',
      'presentCall',
      'presentResult',
      'output',
      'isConcurrencySafe',
    ] as const) {
      const target = makeTool('edit');
      const snap = captureToolShadowSource(target);
      const targetEntry: StableToolShadowEntry<FakeTool> = {
        snapshot: snap,
        optionsKey: undefined,
        shadow: { ...target },
        dispose: vi.fn(),
      };
      if (field === 'description') target.description = 'Changed';
      if (field === 'parameters') target.parameters = { type: 'object', properties: {} };
      if (field === 'execute') target.execute = vi.fn(async (a: unknown) => a);
      if (field === 'presentCall') target.presentCall = vi.fn((a: unknown) => a);
      if (field === 'presentResult') target.presentResult = vi.fn((a: unknown) => a);
      if (field === 'output') target.output = { render: vi.fn((a: unknown) => a) };
      if (field === 'isConcurrencySafe') target.isConcurrencySafe = vi.fn(() => true);
      expect(isSameToolShadowSource(snap, target)).toBe(false);
      expect(canReuseToolShadow(targetEntry, target, undefined)).toBe(false);
    }
  });
});
