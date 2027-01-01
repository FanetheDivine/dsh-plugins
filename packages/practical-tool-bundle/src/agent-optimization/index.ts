/**
 * 「Agent优化」行：按配置装配精简工具 Schema、允许 Shell 并行、后台任务等待规范、pwsh 替换为 bash、change_workdir 与更好的 grep & glob 六个能力。
 * 导出配置 schema、配置规范化与能力入口，供宿主行与测试使用。
 */
import z from '@deepseek-ai/schemastery';

import { apply as applyBashInsteadOfPwsh } from '../bash-instead-of-pwsh/index.ts';
import { apply as applyBetterSearch } from '../better-search/index.ts';
import { apply as applyChangeWorkdir } from '../change-workdir/index.ts';
import { type SettleableFiber, settleFiber } from '../fiber-settle.ts';
import { apply as applyJobBackgroundWait } from '../job-background-wait/index.ts';
import {
  apply as applySlimToolSchema,
  type SlimToolSchemaOptions,
  type SlimToolSchemaOptionsSource,
} from '../slim-tool-schema/index.ts';
import {
  bindToolsChangeHost,
  notifyShellToolsChanged,
  type ToolsChangeEventHost,
} from '../tool-change-coordinator.ts';
import type { Context } from '../types.ts';
import { isRecord } from '../utils.ts';

/** 插件名，与 cordis.patch.yml 中的行 id 一致。 */
export const name = 'agent-optimization';

/** 合并行各能力所需的宿主服务。 */
export const inject = ['tools', 'agents', 'systemPrompt'];

/** 合并行的原始配置选项。 */
export interface AgentOptimizationConfig {
  /** 精简原生工具 Schema 参数，默认开启。 */
  readonly slimToolSchema?: boolean;
  /** 允许 `bash` 与 `pwsh` 并行安全执行，默认开启。 */
  readonly parallelShell?: boolean;
  /** 后台任务等待规范与 `job_output` 影子，默认开启。 */
  readonly jobBackgroundWait?: boolean;
  /** Windows 上替换 `pwsh` 为 Git Bash，默认开启。 */
  readonly bashInsteadOfPwsh?: boolean;
  /** 注册 `change_workdir` 工具并移除 `bash`/`pwsh` 的 `workdir` 参数，默认开启。 */
  readonly changeWorkdir?: boolean;
  /** 让 `glob` 与 `grep` 相对 `path` 匹配，默认开启。 */
  readonly betterSearch?: boolean;
  /** 可选的用户本机 Git Bash 路径。 */
  readonly bashPath?: string;
}

/** 宿主配置表单只展示 volatile 字段；保存后通过 `loader/volatile-update` 实时生效。 */
export const Config = z.object({
  slimToolSchema: z.boolean().default(true).volatile(),
  parallelShell: z.boolean().default(true).volatile(),
  jobBackgroundWait: z.boolean().default(true).volatile(),
  bashInsteadOfPwsh: z.boolean().default(true).volatile(),
  changeWorkdir: z.boolean().default(true).volatile(),
  betterSearch: z.boolean().default(true).volatile(),
  bashPath: z.string().volatile(),
});

/** 规范化后的配置。 */
export interface ResolvedAgentOptimizationConfig {
  readonly slimToolSchema: boolean;
  readonly parallelShell: boolean;
  readonly jobBackgroundWait: boolean;
  readonly bashInsteadOfPwsh: boolean;
  readonly changeWorkdir: boolean;
  readonly betterSearch: boolean;
  readonly bashPath?: string;
}

/** 能力装配入口集合，测试可替换。 */
export interface AgentOptimizationFeatureSet {
  readonly slimToolSchema: (host: Context, options?: SlimToolSchemaOptionsSource) => void;
  readonly jobBackgroundWait: (host: Context) => void;
  readonly bashInsteadOfPwsh: (
    host: Context,
    config?: { readonly bashPath?: string },
  ) => Promise<void>;
  readonly changeWorkdir: (host: Context) => void;
  readonly betterSearch: (host: Context) => Promise<void> | void;
}

/** 默认能力装配入口。 */
const DEFAULT_FEATURES: AgentOptimizationFeatureSet = {
  slimToolSchema: applySlimToolSchema,
  jobBackgroundWait: applyJobBackgroundWait,
  bashInsteadOfPwsh: applyBashInsteadOfPwsh,
  changeWorkdir: applyChangeWorkdir,
  betterSearch: applyBetterSearch,
};

/** 读取配置字段：宿主 volatile 字段带 `.get()`，普通配置直接使用。 */
function configValue(value: unknown): unknown {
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

/** 仅明确的 `false` 关闭能力，缺省与非法值回落默认开启。 */
function booleanOption(value: unknown): boolean {
  const resolved = configValue(value);
  return typeof resolved === 'boolean' ? resolved : true;
}

/**
 * 规范化原始行配置：六个开关默认开启，空白路径视为未设置。
 * @param raw - 宿主传入的原始配置。
 * @returns 规范化后的配置。
 */
export function resolveAgentOptimizationConfig(raw: unknown): ResolvedAgentOptimizationConfig {
  const record = isRecord(raw) ? raw : {};
  const rawPath = configValue(record.bashPath);
  const bashPath =
    typeof rawPath === 'string' && rawPath.trim() !== '' ? rawPath.trim() : undefined;
  return {
    slimToolSchema: booleanOption(record.slimToolSchema),
    parallelShell: booleanOption(record.parallelShell),
    jobBackgroundWait: booleanOption(record.jobBackgroundWait),
    bashInsteadOfPwsh: booleanOption(record.bashInsteadOfPwsh),
    changeWorkdir: booleanOption(record.changeWorkdir),
    betterSearch: booleanOption(record.betterSearch),
    ...(bashPath !== undefined ? { bashPath } : {}),
  };
}

/**
 * 按配置装配工具能力；关闭的能力不注册监听、工具与影子。
 * @param host - 宿主上下文。
 * @param rawConfig - 原始行配置。
 * @param features - 能力装配入口，缺省使用真实实现。
 */
export async function applyAgentOptimization(
  host: Context,
  rawConfig?: AgentOptimizationConfig,
  features: AgentOptimizationFeatureSet = DEFAULT_FEATURES,
): Promise<void> {
  const config = resolveAgentOptimizationConfig(rawConfig);
  if (config.slimToolSchema || config.parallelShell) {
    features.slimToolSchema(host, {
      slimToolSchema: config.slimToolSchema,
      parallelShell: config.parallelShell,
    });
  }
  if (config.jobBackgroundWait) features.jobBackgroundWait(host);
  if (config.bashInsteadOfPwsh) {
    await features.bashInsteadOfPwsh(
      host,
      config.bashPath !== undefined ? { bashPath: config.bashPath } : undefined,
    );
  }
  if (config.changeWorkdir) features.changeWorkdir(host);
  if (config.betterSearch) await features.betterSearch(host);
}

/** 能力子插件键（`slimToolSchema` 统一承载 `slimToolSchema` 与 `parallelShell`）。 */
type FeatureKey =
  | 'slimToolSchema'
  | 'jobBackgroundWait'
  | 'bashInsteadOfPwsh'
  | 'changeWorkdir'
  | 'betterSearch';

/** 可等待、可释放的子插件 fiber 最小结构。 */
interface MountedFeature {
  readonly fiber: SettleableFiber & {
    dispose(): Promise<void> | void;
  };
  readonly bashPath?: string | undefined;
}

/** 按配置声明装配一个能力子插件。 */
function mountFeature(
  ctx: Context,
  key: FeatureKey,
  config: ResolvedAgentOptimizationConfig,
  features: AgentOptimizationFeatureSet,
  getShadowOptions: () => SlimToolSchemaOptions,
): MountedFeature {
  const inject =
    key === 'slimToolSchema'
      ? ['tools', 'agents']
      : key === 'jobBackgroundWait'
        ? ['systemPrompt', 'tools', 'agents']
        : key === 'changeWorkdir'
          ? ['tools', 'workingDirectory']
          : key === 'betterSearch'
            ? ['tools', 'agents', 'subprocess', 'workingDirectory']
            : ['agents', 'systemPrompt'];
  const applyFeature = (scope: Context): void | Promise<void> => {
    if (key === 'slimToolSchema') return features.slimToolSchema(scope, getShadowOptions);
    if (key === 'jobBackgroundWait') return features.jobBackgroundWait(scope);
    if (key === 'changeWorkdir') return features.changeWorkdir(scope);
    if (key === 'betterSearch') return features.betterSearch(scope);
    return features.bashInsteadOfPwsh(
      scope,
      config.bashPath !== undefined ? { bashPath: config.bashPath } : undefined,
    );
  };
  const fiber = ctx.use(
    {
      name: `agent-optimization/${key}`,
      inject,
      apply: (scope) => applyFeature(scope),
    },
    undefined,
  );
  return {
    fiber: fiber as unknown as MountedFeature['fiber'],
    ...(key === 'bashInsteadOfPwsh' ? { bashPath: config.bashPath } : {}),
  };
}

/**
 * 插件启用时按配置装配全部工具能力，并在 volatile 配置更新时热切换能力子插件。
 * `slimToolSchema` 与 `parallelShell` 共用单一影子子插件：单开关变化时原地同步，双关释放。
 * @param ctx - 宿主上下文。
 * @param config - 行配置，字段可以是宿主 volatile 引用。
 * @param features - 能力装配入口，缺省使用真实实现。
 */
export async function apply(
  ctx: Context,
  config?: AgentOptimizationConfig,
  features: AgentOptimizationFeatureSet = DEFAULT_FEATURES,
): Promise<void> {
  const mounted = new Map<FeatureKey, MountedFeature>();
  const keys: readonly FeatureKey[] = [
    'slimToolSchema',
    'jobBackgroundWait',
    'bashInsteadOfPwsh',
    'changeWorkdir',
    'betterSearch',
  ];
  let shadowOptions: SlimToolSchemaOptions = { slimToolSchema: true, parallelShell: true };
  let serial: Promise<void> = Promise.resolve();
  let disposed = false;
  // 根行绑定宿主监听，避免能力子插件热切换时把监听挂到已释放的子上下文。
  const unbindHost = bindToolsChangeHost(ctx as unknown as ToolsChangeEventHost);

  const disposeFeature = async (key: FeatureKey): Promise<void> => {
    const entry = mounted.get(key);
    if (entry === undefined) return;
    mounted.delete(key);
    await entry.fiber.dispose();
  };

  const sync = async (): Promise<void> => {
    if (disposed) return;
    const next = resolveAgentOptimizationConfig(config);
    const prevShadow = shadowOptions;
    shadowOptions = {
      slimToolSchema: next.slimToolSchema,
      parallelShell: next.parallelShell,
    };
    const shadowChanged =
      prevShadow.slimToolSchema !== shadowOptions.slimToolSchema ||
      prevShadow.parallelShell !== shadowOptions.parallelShell;

    for (const key of keys) {
      const enabled =
        key === 'slimToolSchema' ? next.slimToolSchema || next.parallelShell : next[key];
      if (!enabled) {
        await disposeFeature(key);
        continue;
      }
      if (key === 'bashInsteadOfPwsh') {
        const current = mounted.get(key);
        if (current !== undefined && current.bashPath !== next.bashPath) await disposeFeature(key);
      }
      if (mounted.has(key)) {
        if (key === 'slimToolSchema' && shadowChanged) {
          notifyShellToolsChanged(ctx as unknown as ToolsChangeEventHost);
        }
        continue;
      }
      const entry = mountFeature(ctx, key, next, features, () => shadowOptions);
      mounted.set(key, entry);
      await settleFiber(entry.fiber);
    }
  };

  const enqueue = (): Promise<void> => {
    const task = serial.then(sync, sync);
    serial = task.catch(() => undefined);
    return task;
  };

  const offVolatile = ctx.on(
    'loader/volatile-update' as never,
    (() => {
      void enqueue().catch((error: unknown) => {
        ctx.logger?.warn?.(`agent-optimization: failed to apply updated config: ${String(error)}`);
      });
    }) as never,
  );
  ctx.effect(
    () => async () => {
      disposed = true;
      offVolatile?.();
      await serial.catch(() => undefined);
      await Promise.allSettled([...mounted.keys()].map((key) => disposeFeature(key)));
      unbindHost();
    },
    'agent-optimization: feature lifecycle',
  );

  await enqueue();
}
