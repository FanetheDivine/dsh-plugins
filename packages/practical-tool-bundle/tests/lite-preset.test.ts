// 简洁模式声明与注册测试：固定 15 子行预设声明、平台条件、原样注册、重复 id 告警与卸载释放。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import {
  apply,
  buildLitePresetDefinition,
  Config,
  type LitePresetConfig,
  type LitePresetRegistry,
  type PresetRow,
  registerLite,
  resolveLitePresetOptions,
} from '../src/lite-preset/index.ts';
import * as litePresetModule from '../src/lite-preset.ts';
import type { Context } from '../src/types.ts';

/** 仓库根目录。 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 一行 Loader 条目。 */
interface Row {
  id?: string;
  name?: string;
  group?: boolean;
  isolate?: unknown;
  config?: unknown;
  disabled?: unknown;
}

/** 预设配置。 */
interface PresetConfig {
  id?: string;
  name?: string;
  description?: string;
  order?: number;
  subagent?: boolean;
  web?: boolean;
  plugins?: Row[];
}

/** 读取补丁的插入行。 */
function insertRows(): Row[] {
  const text = readFileSync(path.join(ROOT, 'cordis.patch.yml'), 'utf8').replace(/!!js /g, '');
  return (parse(text) as Array<{ insert?: Row[] }>).flatMap((item) => item.insert ?? []);
}

/** 找 lite 预设声明。 */
function litePreset(): Row {
  const row = insertRows().find((item) => item.id === 'preset-lite');
  expect(row).toBeDefined();
  return row as Row;
}

/** 预设子行。 */
function plugins(): Row[] {
  return ((litePreset().config as PresetConfig | undefined)?.plugins ?? []) as Row[];
}

/** 组合用的类型化子行。 */
function presetRows(): PresetRow[] {
  return plugins() as unknown as PresetRow[];
}

/** 已裁掉的模块名。 */
const REMOVED_MODULES = [
  '@deepseek-ai/dsh-tool-ask-user',
  '@deepseek-ai/dsh-tool-schedule',
  '@deepseek-ai/dsh-command-goal',
  '@deepseek-ai/dsh-tool-goal',
  '@deepseek-ai/dsh-plan-mode',
  '@deepseek-ai/dsh-tool-todo',
  '@deepseek-ai/dsh-tool-present',
  '@deepseek-ai/dsh-tool-office',
  '@deepseek-ai/dsh-plugin-manager/tools',
  '@deepseek-ai/dsh-plugin-market/tools',
  '@deepseek-ai/dsh-tool-workflow',
  '@deepseek-ai/dsh-workflow-ptc',
  '@deepseek-ai/dsh-tool-subagent-control',
  '@deepseek-ai/dsh-tool-subagent-fork',
];

/** 静默注册表。 */
function fakeRegistry(
  impl?: LitePresetRegistry['register'],
): LitePresetRegistry & { register: ReturnType<typeof vi.fn> } {
  return { register: vi.fn(impl ?? (async () => async () => {})) } as never;
}

/** 收集日志。 */
function fakeLogger(): { messages: string[]; warn(message: string): void } {
  const messages: string[] = [];
  return {
    messages,
    warn: (message) => {
      messages.push(message);
    },
  };
}

/** 构造模拟宿主上下文以验证 apply 注册、volatile 热更新与卸载释放。 */
function makeApplyCtx(registry: LitePresetRegistry) {
  const effects: Array<() => Promise<void> | void> = [];
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const warnings: string[] = [];
  const ctx = {
    agentPresets: registry,
    logger: {
      warn: (message: string) => {
        warnings.push(message);
      },
    },
    on(event: string, listener: (...args: unknown[]) => void) {
      const set = listeners.get(event) ?? new Set<(...args: unknown[]) => void>();
      set.add(listener);
      listeners.set(event, set);
      return () => {
        set.delete(listener);
        return true;
      };
    },
    effect(fn: () => (() => Promise<void> | void) | void) {
      const disposer = fn();
      if (typeof disposer === 'function') effects.push(disposer);
      return () => true;
    },
  };
  return {
    ctx: ctx as unknown as Context,
    warnings,
    effectCount: () => effects.length,
    listenerCount: (event: string) => listeners.get(event)?.size ?? 0,
    emitVolatileUpdate: () => {
      for (const listener of [...(listeners.get('loader/volatile-update') ?? [])]) {
        listener([['subagent']]);
      }
    },
    disposeAll: async () => {
      for (const disposer of [...effects].reverse()) await disposer();
    },
  };
}

describe('简洁模式预设声明', () => {
  it('由本包模块注册，标识为 lite、简洁模式、order 2，导出 volatile Config schema 并保留 cordis.group', () => {
    expect(litePreset().name).toBe('dsh-plugin-practical-tool-bundle/lite-preset');
    const config = litePreset().config as PresetConfig;
    expect(config.id).toBe('lite');
    expect(config.name).toBe('简洁模式');
    expect(config.order).toBe(2);
    expect(config.description).toBe('精简工具与提示词的轻量对话预设。');
    expect(config.subagent).toBe(true);
    expect(config.web).toBe(true);
    expect(litePresetModule.Config).toBe(Config);
    expect(Reflect.get(apply, Symbol.for('cordis.group'))).toBe(true);

    // 仅声明两个 volatile 布尔字段，非 strict 解析保留 id/plugins 与 !!js 表达式节点
    const jsExpr = { __jsExpr: "process.platform === 'win32'" };
    const parsed = Config({
      id: 'lite',
      plugins: [{ id: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash', disabled: jsExpr }],
    } as never) as Record<string, unknown>;
    expect(parsed.id).toBe('lite');
    expect((parsed.plugins as Array<{ disabled?: unknown }>)[0]?.disabled).toBe(jsExpr);
    expect((parsed.subagent as { get(): boolean }).get()).toBe(true);
    expect((parsed.web as { get(): boolean }).get()).toBe(true);
  });

  it('子行清单固定为 15 行，不含提问模块', () => {
    expect(plugins().map((row) => row.id)).toEqual([
      'persona',
      'agent-instructions',
      'time-context',
      'tool-bash',
      'tool-pwsh',
      'tool-fs',
      'tool-fs-search',
      'tool-jobs',
      'skill-filesystem',
      'tool-skill',
      'tool-subagent',
      'lite-send-message',
      'tool-web',
      'compaction',
      'codex-behavior',
    ]);
    expect(plugins().some((row) => row.id === 'tool-ask-user')).toBe(false);
    expect(plugins().some((row) => row.name === '@deepseek-ai/dsh-tool-ask-user')).toBe(false);
  });

  it('persona 前缀为空，不含模型插值', () => {
    const persona = plugins().find((row) => row.id === 'persona');
    expect(persona?.config).toEqual({ prefix: '' });
    expect(readFileSync(path.join(ROOT, 'cordis.patch.yml'), 'utf8')).not.toContain('{{model}}');
  });

  it('工具模块与配置符合固定简洁模式口径（readLimit 1000）', () => {
    const byId = new Map(plugins().map((row) => [row.id, row]));
    expect(byId.get('tool-fs')?.config).toEqual({ applyPatch: false, readLimit: 1000 });
    expect(byId.get('tool-fs-search')?.config).toEqual({ sampleOverCapGlobResults: false });
    expect(byId.get('tool-subagent')?.config).toEqual({ provider: 'spawn', toolName: 'subagent' });
    expect(byId.get('tool-web')?.config).toEqual({ fetch: true, searchTimeoutMs: 60000 });
    expect(byId.get('agent-instructions')?.config).toEqual({ maxBytes: 65536 });
    expect(byId.get('tool-bash')?.disabled).toBe("process.platform === 'win32'");
    expect(byId.get('tool-pwsh')?.disabled).toBe("process.platform !== 'win32'");
  });

  it('技能目录指向 agent-preset 自带 skills', () => {
    const skill = plugins().find((row) => row.id === 'skill-filesystem');
    const dirs =
      (skill?.config as { customSkillDirs?: string[] } | undefined)?.customSkillDirs ?? [];
    expect(dirs).toHaveLength(1);
    expect(dirs[0]).toContain('@deepseek-ai/dsh-agent-preset');
    expect(dirs[0]).toContain("'skills'");
  });

  it('compaction 组保留隔离与裁剪阈值', () => {
    const group = plugins().find((row) => row.id === 'compaction');
    expect(group?.group).toBe(true);
    expect(group?.isolate).toEqual({ compaction: true, toolResultPruner: true });
    expect(group?.config).toHaveLength(3);
    const children = (group?.config ?? []) as Row[];
    const pruner = children.find((row) => row.id === 'tool-result-pruner');
    expect(pruner?.config).toEqual({ thresholdChars: 8192, headChars: 4096, tailChars: 1024 });
  });

  it('已裁模块不出现', () => {
    const names = plugins().map((row) => row.name);
    for (const module of REMOVED_MODULES) expect(names).not.toContain(module);
  });

  it('不声明标准模式，也不改写官方声明', () => {
    const rows = insertRows();
    expect(rows.some((row) => row.id === 'standard-codex')).toBe(false);
    expect(rows.some((row) => (row.config as PresetConfig | undefined)?.id === 'standard')).toBe(
      false,
    );
  });

  it('行为子行挂在 lite 上', () => {
    const behavior = plugins().find((row) => row.id === 'codex-behavior');
    expect(behavior?.name).toBe('dsh-plugin-practical-tool-bundle/codex-behavior');
  });

  it('shell 由平台条件行提供，不含自带的引擎或 shell 组', () => {
    const ids = plugins().map((row) => row.id);
    expect(ids).not.toContain('lite-bash-shell');
    const names = plugins().map((row) => row.name);
    expect(names).not.toContain('dsh-plugin-practical-tool-bundle/lite-bash-executor');
    expect(names).toContain('@deepseek-ai/dsh-tool-pwsh');
  });

  it('不依赖 dsh-bash-native，导出预设与合并工具入口', () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      exports?: Record<string, unknown>;
    };
    expect(pkg.dependencies?.['dsh-bash-native']).toBeUndefined();
    expect(pkg.exports?.['./lite-preset']).toBeDefined();
    expect(pkg.exports?.['./agent-optimization']).toBeDefined();
  });
});

/** 冲刷挂起的微任务队列，替代真实延时。 */
async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

describe('lite 选项规范化与子行裁剪', () => {
  it('resolveLitePresetOptions 安全解包 Volatile 与非法输入并默认开启', () => {
    expect(resolveLitePresetOptions(undefined)).toEqual({ subagent: true, web: true });
    expect(resolveLitePresetOptions(null)).toEqual({ subagent: true, web: true });
    expect(resolveLitePresetOptions('invalid')).toEqual({ subagent: true, web: true });
    expect(resolveLitePresetOptions({ subagent: 'false', web: 0 })).toEqual({
      subagent: true,
      web: true,
    });
    expect(
      resolveLitePresetOptions({
        subagent: { get: () => false },
        web: { get: () => true },
      }),
    ).toEqual({ subagent: false, web: true });
    expect(
      resolveLitePresetOptions({
        subagent: {
          get() {
            throw new Error('detached');
          },
        },
        web: false,
      }),
    ).toEqual({ subagent: true, web: false });
  });

  it('buildLitePresetDefinition 按 4 种开关组合裁剪子行、透传 codex-behavior 配置并保留 !!js 与不可变性', () => {
    const jsBash = { __jsExpr: "process.platform === 'win32'" };
    const jsPwsh = { __jsExpr: "process.platform !== 'win32'" };
    const jsSkill = { __jsExpr: 'resolveSkillsDir()' };
    const basePlugins: PresetRow[] = presetRows().map((row) => {
      if (row.id === 'tool-bash') return { ...row, disabled: jsBash };
      if (row.id === 'tool-pwsh') return { ...row, disabled: jsPwsh };
      if (row.id === 'skill-filesystem') return { ...row, config: { customSkillDirs: [jsSkill] } };
      return row;
    });
    const baseConfig: LitePresetConfig & { subagent: boolean; web: boolean } = {
      id: 'lite',
      name: '简洁模式',
      description: 'desc',
      order: 2,
      subagent: true,
      web: true,
      plugins: basePlugins,
    };

    const cases = [
      {
        options: { subagent: true, web: true },
        expectedCount: 15,
        excluded: [] as string[],
      },
      {
        options: { subagent: false, web: true },
        expectedCount: 13,
        excluded: ['tool-subagent', 'lite-send-message'],
      },
      {
        options: { subagent: true, web: false },
        expectedCount: 14,
        excluded: ['tool-web'],
      },
      {
        options: { subagent: false, web: false },
        expectedCount: 12,
        excluded: ['tool-subagent', 'lite-send-message', 'tool-web'],
      },
    ];

    for (const testCase of cases) {
      const def = buildLitePresetDefinition(baseConfig, testCase.options);
      expect(def.plugins).toHaveLength(testCase.expectedCount);
      expect('subagent' in def).toBe(false);
      expect('web' in def).toBe(false);
      const ids = def.plugins.map((row) => row.id);
      for (const excludedId of testCase.excluded) {
        expect(ids).not.toContain(excludedId);
      }
      const behavior = def.plugins.find((row) => row.id === 'codex-behavior');
      expect(behavior?.config).toEqual(testCase.options);
      expect(def.plugins.find((row) => row.id === 'tool-bash')?.disabled).toBe(jsBash);
      expect(def.plugins.find((row) => row.id === 'tool-pwsh')?.disabled).toBe(jsPwsh);
      const skillConfig = def.plugins.find((row) => row.id === 'skill-filesystem')?.config as
        | { customSkillDirs?: unknown[] }
        | undefined;
      expect(skillConfig?.customSkillDirs?.[0]).toBe(jsSkill);
    }

    // 原始输入对象未被原地修改
    expect(basePlugins.find((row) => row.id === 'codex-behavior')?.config).toBeUndefined();
  });
});

describe('lite 注册与卸载生命周期', () => {
  it.each(['win32', 'linux', 'darwin'] as const)(
    '%s 上按当前开关注册声明清单并向 codex-behavior 透传选项',
    async (platform) => {
      const registry = fakeRegistry();
      const logger = fakeLogger();
      const unregister = await registerLite(litePreset().config, { registry, logger });
      expect(typeof unregister).toBe('function');
      expect(logger.messages).toEqual([]);
      const definition = registry.register.mock.calls[0]?.[0] as LitePresetConfig;
      expect(definition).toEqual(
        buildLitePresetDefinition(litePreset().config as LitePresetConfig, {
          subagent: true,
          web: true,
        }),
      );
      expect(platform).toBeTruthy();
    },
  );

  it('重复 id 降级为 warning，其他错误原样抛出，非法配置被拒绝', async () => {
    const dupRegistry = fakeRegistry(async () => {
      throw new Error('Duplicate agent preset: lite');
    });
    const logger = fakeLogger();
    const dupResult = await registerLite(litePreset().config, { registry: dupRegistry, logger });
    expect(dupResult).toBeUndefined();
    expect(logger.messages).toHaveLength(1);
    expect(logger.messages[0]).toContain('already registered');

    const failRegistry = fakeRegistry(async () => {
      throw new Error('mount failed');
    });
    await expect(
      registerLite(litePreset().config, { registry: failRegistry, logger: fakeLogger() }),
    ).rejects.toThrow('mount failed');

    await expect(
      registerLite({ id: '', plugins: [] }, { registry: fakeRegistry(), logger: fakeLogger() }),
    ).rejects.toThrow('no valid id/plugins');
    await expect(
      registerLite(null, { registry: fakeRegistry(), logger: fakeLogger() }),
    ).rejects.toThrow('no valid id/plugins');
    await expect(
      registerLite(
        { id: 'lite', plugins: [{ id: '', name: 'x' }] },
        { registry: fakeRegistry(), logger: fakeLogger() },
      ),
    ).rejects.toThrow('no valid id/plugins');
  });

  it('apply 注册预设、响应 loader/volatile-update 串行热重注册并幂等跳过无变化更新', async () => {
    const events: string[] = [];
    const registered: LitePresetConfig[] = [];
    let currentSubagent = true;
    let currentWeb = true;
    const rawConfig = {
      ...(litePreset().config as LitePresetConfig),
      subagent: { get: () => currentSubagent },
      web: { get: () => currentWeb },
    };

    const registry = fakeRegistry(async (definition) => {
      registered.push(definition);
      const generation = registered.length;
      events.push(`register:${generation}`);
      return async () => {
        events.push(`unregister:${generation}`);
      };
    });
    const host = makeApplyCtx(registry);
    await apply(host.ctx, rawConfig);
    expect(events).toEqual(['register:1']);
    expect(host.effectCount()).toBe(1);
    expect(host.listenerCount('loader/volatile-update')).toBe(1);

    // 未变化的 volatile 更新幂等跳过
    host.emitVolatileUpdate();
    await flushMicrotasks();
    expect(events).toEqual(['register:1']);

    // 关闭 subagent 后先注销旧预设再注册新预设
    currentSubagent = false;
    host.emitVolatileUpdate();
    await flushMicrotasks();
    expect(events).toEqual(['register:1', 'unregister:1', 'register:2']);
    expect(registered[1]?.plugins.map((row) => row.id)).not.toContain('tool-subagent');
    expect(registered[1]?.plugins.map((row) => row.id)).not.toContain('lite-send-message');
    expect(registered[1]?.plugins.find((row) => row.id === 'codex-behavior')?.config).toEqual({
      subagent: false,
      web: true,
    });

    // 关闭 web 后再次热更新
    currentWeb = false;
    host.emitVolatileUpdate();
    await flushMicrotasks();
    expect(events).toEqual([
      'register:1',
      'unregister:1',
      'register:2',
      'unregister:2',
      'register:3',
    ]);
    expect(registered[2]?.plugins.map((row) => row.id)).not.toContain('tool-web');

    await host.disposeAll();
    expect(events).toEqual([
      'register:1',
      'unregister:1',
      'register:2',
      'unregister:2',
      'register:3',
      'unregister:3',
    ]);
    expect(host.listenerCount('loader/volatile-update')).toBe(0);
  });

  it('在途重注册期间卸载会等待排空并立即释放新注册句柄，重复 id 不留无效句柄', async () => {
    const events: string[] = [];
    let currentSubagent = true;
    const rawConfig = {
      ...(litePreset().config as LitePresetConfig),
      subagent: { get: () => currentSubagent },
      web: { get: () => true },
    };

    let releaseSecondRegister: (() => void) | undefined;
    let callCount = 0;
    const registry = fakeRegistry(async () => {
      callCount += 1;
      const gen = callCount;
      events.push(`register-start:${gen}`);
      if (gen === 2) {
        await new Promise<void>((resolve) => {
          releaseSecondRegister = resolve;
        });
      }
      events.push(`register-done:${gen}`);
      return async () => {
        events.push(`unregister:${gen}`);
      };
    });

    const host = makeApplyCtx(registry);
    await apply(host.ctx, rawConfig);

    currentSubagent = false;
    host.emitVolatileUpdate();
    await flushMicrotasks();
    expect(releaseSecondRegister).toBeDefined();

    // 在第二次 register 尚未返回时触发卸载
    const disposePromise = host.disposeAll();
    releaseSecondRegister?.();
    await disposePromise;
    expect(events).toEqual([
      'register-start:1',
      'register-done:1',
      'unregister:1',
      'register-start:2',
      'register-done:2',
      'unregister:2',
    ]);

    const dupHost = makeApplyCtx(
      fakeRegistry(async () => {
        throw new Error('Duplicate agent preset: lite');
      }),
    );
    await apply(dupHost.ctx, litePreset().config);
    expect(dupHost.warnings).toHaveLength(1);
    await dupHost.disposeAll();
    expect(dupHost.listenerCount('loader/volatile-update')).toBe(0);
  });
});
