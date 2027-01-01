/**
 * 简洁模式预设行：按 `subagent` 与 `web` 开关裁剪可选工具子行并透传给 `codex-behavior`，
 * 注册到宿主预设注册表并在 `loader/volatile-update` 时串行热重注册。
 */

import z from '@deepseek-ai/schemastery';

import type { Context } from '../types.ts';
import { isRecord } from '../utils.ts';

/** 插件名，与 cordis.patch.yml 中的行 id 一致。 */
export const name = 'lite-preset';

/** 只依赖预设注册表。 */
export const inject = ['agentPresets'];

/** 宿主配置表单投影的可热更新开关 schema；非 strict 解析保留预设声明与 `!!js` 节点。 */
export const Config = z.object({
  subagent: z.boolean().default(true).volatile(),
  web: z.boolean().default(true).volatile(),
});

/** 规范化后的简洁模式可选工具组开关。 */
export interface ResolvedLitePresetOptions {
  /** 是否启用 `subagent` 与 `send_message` 工具及指引。 */
  readonly subagent: boolean;
  /** 是否启用 `web_fetch` 与 `web_search` 工具及指引。 */
  readonly web: boolean;
}

/** 一条预设子行；字段按需保留原始配置。 */
export interface PresetRow {
  readonly id: string;
  readonly name: string;
  readonly group?: boolean;
  readonly isolate?: Readonly<Record<string, boolean>>;
  readonly config?: unknown;
  readonly disabled?: boolean | { readonly __jsExpr: string };
}

/** 预设声明的配置。 */
export interface LitePresetConfig {
  readonly id: string;
  readonly name?: string;
  readonly description?: string;
  readonly order?: number;
  readonly subagent?: boolean;
  readonly web?: boolean;
  readonly plugins: readonly PresetRow[];
}

/** 宿主预设注册表的最小接口。 */
export interface LitePresetRegistry {
  register(definition: LitePresetConfig): Promise<() => Promise<void>>;
}

/** 注册所需的宿主接缝，单元测试可替换。 */
export interface LiteRegistrationDeps {
  readonly registry: LitePresetRegistry;
  readonly logger: { warn(message: string): void };
}

/** `subagent` 开关控制的预设子行 id 集合。 */
const SUBAGENT_ROW_IDS = new Set(['tool-subagent', 'lite-send-message']);

/** `web` 开关控制的预设子行 id。 */
const WEB_ROW_ID = 'tool-web';

/** 系统提示词行为子行 id。 */
const CODEX_BEHAVIOR_ROW_ID = 'codex-behavior';

/** 解包宿主 `Volatile` 字段或读取普通配置值。 */
function unwrapConfigValue(value: unknown): unknown {
  if (typeof value === 'object' && value !== null) {
    const getter = (value as { get?: unknown }).get;
    if (typeof getter === 'function') {
      try {
        return (getter as () => unknown).call(value);
      } catch {
        return undefined;
      }
    }
  }
  return value;
}

/**
 * 规范化简洁模式开关配置：仅明确的 `false` 关闭能力，缺省与非法值回落默认开启。
 * @param raw - 宿主传入的原始行配置。
 */
export function resolveLitePresetOptions(raw: unknown): ResolvedLitePresetOptions {
  if (!isRecord(raw)) return { subagent: true, web: true };
  return {
    subagent: unwrapConfigValue(raw.subagent) !== false,
    web: unwrapConfigValue(raw.web) !== false,
  };
}

/**
 * 按当前开关派生提交给宿主 `agentPresets.register` 的预设定义：
 * 裁剪已关闭的可选工具子行，向 `codex-behavior` 注入开关配置，并原样保留其余子行与 `!!js` 节点。
 * @param config - 原始预设行配置。
 * @param options - 规范化后的开关选项。
 */
export function buildLitePresetDefinition(
  config: LitePresetConfig,
  options: ResolvedLitePresetOptions,
): LitePresetConfig {
  const plugins: PresetRow[] = [];
  for (const row of config.plugins) {
    if (!options.subagent && SUBAGENT_ROW_IDS.has(row.id)) continue;
    if (!options.web && row.id === WEB_ROW_ID) continue;
    if (row.id === CODEX_BEHAVIOR_ROW_ID) {
      plugins.push({
        ...row,
        config: { subagent: options.subagent, web: options.web },
      });
      continue;
    }
    plugins.push(row);
  }
  return {
    id: config.id,
    ...(config.name !== undefined ? { name: config.name } : {}),
    ...(config.description !== undefined ? { description: config.description } : {}),
    ...(config.order !== undefined ? { order: config.order } : {}),
    plugins,
  };
}

/** 是否为可用的预设配置。 */
function isLitePresetConfig(value: unknown): value is LitePresetConfig {
  if (typeof value !== 'object' || value === null) return false;
  const { id, plugins } = value as Record<string, unknown>;
  if (typeof id !== 'string' || id.trim() === '') return false;
  if (!Array.isArray(plugins) || plugins.length === 0) return false;
  return plugins.every((row) => {
    if (typeof row !== 'object' || row === null) return false;
    const { id: rowId, name: rowName } = row as Record<string, unknown>;
    return (
      typeof rowId === 'string' && rowId !== '' && typeof rowName === 'string' && rowName !== ''
    );
  });
}

/** 注册表拒绝重复 id 时的固定消息。 */
function isDuplicatePreset(error: unknown, id: string): boolean {
  return error instanceof Error && error.message === `Duplicate agent preset: ${id}`;
}

/** 判断两份选项是否完全一致。 */
function sameOptions(
  left: ResolvedLitePresetOptions | undefined,
  right: ResolvedLitePresetOptions,
): boolean {
  return left !== undefined && left.subagent === right.subagent && left.web === right.web;
}

/**
 * 按当前配置裁剪并注册 lite 预设；重复 id 降级为 warning。
 * @param config - 预设行配置。
 * @param deps - 注册表与日志。
 * @returns 注销函数；重复 id 时为 undefined。
 * @throws 配置非法或注册表返回其他错误时抛出。
 */
export async function registerLite(
  config: unknown,
  deps: LiteRegistrationDeps,
): Promise<(() => Promise<void>) | undefined> {
  if (!isLitePresetConfig(config)) {
    throw new Error('lite-preset: the preset row carries no valid id/plugins');
  }
  const options = resolveLitePresetOptions(config);
  const definition = buildLitePresetDefinition(config, options);
  try {
    return await deps.registry.register(definition);
  } catch (error) {
    if (isDuplicatePreset(error, config.id)) {
      deps.logger.warn(
        `lite: preset '${config.id}' is already registered in this process; keeping the earlier registration until restart`,
      );
      return undefined;
    }
    throw error;
  }
}

/** 宿主上下文的最小视图。 */
interface HostContext extends Context {
  readonly agentPresets: LitePresetRegistry;
}

/**
 * 插件启用时按当前开关注册 lite，并在 `loader/volatile-update` 时串行热重注册；卸载时释放。
 * @param ctx - 宿主上下文。
 * @param config - `preset-lite` 行的配置。
 */
export async function apply(ctx: Context, config?: unknown): Promise<void> {
  const host = ctx as HostContext;
  const deps: LiteRegistrationDeps = {
    registry: host.agentPresets,
    logger: {
      warn: (message) => ctx.logger?.warn?.(message),
    },
  };

  let currentUnregister: (() => Promise<void>) | undefined;
  let appliedOptions: ResolvedLitePresetOptions | undefined;
  let serial: Promise<void> = Promise.resolve();
  let disposed = false;

  const sync = async (): Promise<void> => {
    if (disposed) return;
    const next = resolveLitePresetOptions(config);
    if (sameOptions(appliedOptions, next)) return;

    if (currentUnregister !== undefined) {
      const releasePrevious = currentUnregister;
      currentUnregister = undefined;
      await releasePrevious();
    }
    if (disposed) return;

    const unregister = await registerLite(config, deps);
    if (disposed) {
      if (unregister !== undefined) await unregister();
      return;
    }
    currentUnregister = unregister;
    appliedOptions = next;
  };

  const enqueue = (): Promise<void> => {
    const task = serial.then(sync, sync);
    serial = task.catch(() => undefined);
    return task;
  };

  const offVolatile =
    typeof ctx.on === 'function'
      ? ctx.on(
          'loader/volatile-update' as never,
          (() => {
            void enqueue().catch((error: unknown) => {
              ctx.logger?.warn?.(`lite-preset: failed to apply updated config: ${String(error)}`);
            });
          }) as never,
        )
      : undefined;

  ctx.effect(
    () => async () => {
      disposed = true;
      offVolatile?.();
      await serial.catch(() => undefined);
      if (currentUnregister !== undefined) {
        const release = currentUnregister;
        currentUnregister = undefined;
        await release();
      }
    },
    'lite-preset.registration',
  );

  await enqueue();
}

// 让 Loader 保留 plugins 里的 !!js 节点，由预设注册表在挂载时求值。
Object.defineProperty(apply, Symbol.for('cordis.group'), { value: true });
