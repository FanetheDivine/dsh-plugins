/**
 * 精简工具 Schema 与 Shell 并行安全能力：
 * - `slimToolSchema` 开启时，在原生工具执行（native）会话作用域内裁剪 `bash`/`pwsh`/`edit`/`write` 参数与引导句；
 * - `parallelShell` 开启时，对所有 Agent（含 PTC 等自定义执行器预设）的 `bash`/`pwsh` 设置并行安全；
 * - 会话自有层同名 shell 工具回退共享可逆原地补丁；停用或关闭开关时无损恢复原始定义。
 */
import {
  recordAgentOptimizationProbe,
  registerShellShadowHandler,
  subscribeToolsChange,
  suppressToolsChange,
} from '../tool-change-coordinator.ts';
import {
  canReuseToolShadow,
  captureToolShadowSource,
  resolveToolRegistration,
  type StableToolShadowEntry,
  type ToolRegistrationLookupLike,
} from '../tool-shadow-reuse.ts';
import type { Context } from '../types.ts';
import { applyInPlaceToolPatch, restoreInPlaceTool } from './in-place.ts';
import {
  isSlimShellTarget,
  SLIM_SHELL_TOOL_NAMES,
  SLIM_TOOL_NAMES,
  slimToolDefinition,
  type ToolDefinitionLike,
  type ToolTransformOptions,
} from './transform.ts';

/** 插件名，与 cordis.patch.yml 中的行 id 一致。 */
export const name = 'slim-tool-schema';

/** 依赖工具注册表与 live Agent 注册表。 */
export const inject = ['tools', 'agents'];

/** 识别自定义工具执行器/根注册表模块（如 PTC），这些会话不套用原生 Schema 裁剪。 */
const CUSTOM_EXECUTOR_PATTERN = /tool-(?:executor|registry)-(?!native\b)/;

/** 宿主工具服务用到的最小方法集。 */
export interface ToolsServiceLike extends ToolRegistrationLookupLike<ToolDefinitionLike> {
  register(definition: ToolDefinitionLike): () => void;
}

/** 单个 live Agent 暴露的最小结构。 */
export interface AgentLike {
  readonly id: string;
  readonly ctx: Context & { readonly tools: ToolsServiceLike };
}

/** Agent 注册表用到的最小方法集。 */
export interface AgentRegistryLike {
  list(): readonly AgentLike[];
}

/** 预设注册表用到的最小检测接口（可选服务）。 */
export interface AgentPresetsLike {
  inspectCompositions?(
    ctx?: Context,
  ): ReadonlyArray<{ readonly modules: ReadonlyArray<{ readonly moduleName: string }> }>;
}

/** 宿主上下文最小结构。 */
type HostContext = Omit<Context, 'tools' | 'agents'> & {
  readonly tools: ToolsServiceLike;
  readonly agents: AgentRegistryLike;
};

/** 判断一个会话是否使用非原生工具执行器（例如 PTC）。 */
export function usesCustomExecutor(ctx: Pick<Context, 'get'>, agent: AgentLike): boolean {
  const presets = ctx.get('agentPresets') as AgentPresetsLike | undefined;
  if (presets === undefined || typeof presets.inspectCompositions !== 'function') return false;
  try {
    const inspections = presets.inspectCompositions(agent.ctx);
    return inspections.some((inspection) =>
      inspection.modules.some((mod) => CUSTOM_EXECUTOR_PATTERN.test(mod.moduleName)),
    );
  } catch {
    return false;
  }
}

/** 统一工具影子能力运行时开关。 */
export interface SlimToolSchemaOptions {
  /** 是否对原生会话裁剪工具 Schema，默认 `true`。 */
  readonly slimToolSchema?: boolean;
  /** 是否对全部 Agent 的 `bash`/`pwsh` 启用并行安全，默认 `false`。 */
  readonly parallelShell?: boolean;
}

/** 静态或实时读取的选项来源。 */
export type SlimToolSchemaOptionsSource = SlimToolSchemaOptions | (() => SlimToolSchemaOptions);

/** 单个会话维护的稳定影子表类型（按工具级组合选项键复用）。 */
export type SlimShadowMap = Map<
  AgentLike,
  Map<string, StableToolShadowEntry<ToolDefinitionLike, string>>
>;

/** 读取规范化后的布尔开关组合；未传选项时保持历史默认 `{ slimToolSchema: true, parallelShell: false }`。 */
function resolveShadowOptions(source: SlimToolSchemaOptionsSource | undefined): {
  readonly slim: boolean;
  readonly parallelShell: boolean;
} {
  const raw = typeof source === 'function' ? source() : source;
  return {
    slim: raw?.slimToolSchema ?? true,
    parallelShell: raw?.parallelShell ?? false,
  };
}

/** 释放某个 Agent 的全部影子注册与原地补丁。 */
function releaseAgentShadows(
  host: HostContext,
  agent: AgentLike,
  shadows: SlimShadowMap,
  inPlaceByAgent?: Map<AgentLike, Set<ToolDefinitionLike>>,
): void {
  const patchedSet = inPlaceByAgent?.get(agent);
  if (patchedSet !== undefined) {
    inPlaceByAgent?.delete(agent);
    for (const tool of patchedSet) restoreInPlaceTool(tool);
  }
  const entries = shadows.get(agent);
  if (entries === undefined) return;
  shadows.delete(agent);
  recordAgentOptimizationProbe(host, 'slimShadowsReleased', entries.size);
  suppressToolsChange(host, () => {
    for (const entry of entries.values()) entry.dispose();
  });
}

/** 释放某个 Agent 指定工具名的影子注册与原地补丁。 */
function releaseSingleShadow(
  host: HostContext,
  agent: AgentLike,
  toolName: string,
  shadows: SlimShadowMap,
  inPlaceByAgent?: Map<AgentLike, Set<ToolDefinitionLike>>,
): void {
  const patchedSet = inPlaceByAgent?.get(agent);
  if (patchedSet !== undefined) {
    for (const tool of [...patchedSet]) {
      if (tool.name === toolName) {
        restoreInPlaceTool(tool);
        patchedSet.delete(tool);
      }
    }
    if (patchedSet.size === 0) inPlaceByAgent?.delete(agent);
  }
  const entries = shadows.get(agent);
  const entry = entries?.get(toolName);
  if (entries === undefined || entry === undefined) return;
  entries.delete(toolName);
  if (entries.size === 0) shadows.delete(agent);
  recordAgentOptimizationProbe(host, 'slimShadowsReleased', 1);
  suppressToolsChange(host, () => {
    entry.dispose();
  });
}

/**
 * 在一个 live Agent 的作用域内同步裁剪与并行安全影子定义。
 * 底层源定义、核心字段与工具级选项键未变时复用原影子对象实例以保持 `ToolStep` 严格引用稳定，仅在真实变更时重建。
 */
export function syncAgentShadows(
  host: HostContext,
  agent: AgentLike,
  shadows: SlimShadowMap,
  inPlaceByAgent?: Map<AgentLike, Set<ToolDefinitionLike>>,
  options?: SlimToolSchemaOptions,
): void {
  suppressToolsChange(host, () => {
    const resolved = resolveShadowOptions(options);
    const applySlim = resolved.slim && !usesCustomExecutor(host, agent);
    const applyParallel = resolved.parallelShell;
    if (!applySlim && !applyParallel) {
      releaseAgentShadows(host, agent, shadows, inPlaceByAgent);
      return;
    }

    const targetNames: readonly string[] = applySlim ? SLIM_TOOL_NAMES : SLIM_SHELL_TOOL_NAMES;
    const targetSet = new Set<string>(targetNames);

    const prevEntries = shadows.get(agent);
    const prevPatched = inPlaceByAgent?.get(agent);
    let releasedCount = 0;
    let registeredCount = 0;
    let reusedCount = 0;

    if (prevEntries !== undefined) {
      for (const [toolName, entry] of [...prevEntries]) {
        if (targetSet.has(toolName)) continue;
        prevEntries.delete(toolName);
        entry.dispose();
        releasedCount += 1;
      }
    }
    if (prevPatched !== undefined) {
      for (const tool of [...prevPatched]) {
        restoreInPlaceTool(tool);
        prevPatched.delete(tool);
      }
    }

    const nextEntries = new Map<string, StableToolShadowEntry<ToolDefinitionLike, string>>();
    const nextPatched = new Set<ToolDefinitionLike>();

    for (const toolName of targetNames) {
      const prev = prevEntries?.get(toolName);
      if (prev !== undefined) {
        prevEntries?.delete(toolName);
        prev.dispose();
      }

      const original = resolveToolRegistration(host.tools, toolName, agent);
      if (original === undefined) {
        if (prev !== undefined) releasedCount += 1;
        continue;
      }

      const toolOptions: ToolTransformOptions = isSlimShellTarget(toolName)
        ? { slim: applySlim, parallelShell: applyParallel }
        : { slim: applySlim, parallelShell: false };
      const optionsKey = `${toolOptions.slim ? '1' : '0'}:${toolOptions.parallelShell ? '1' : '0'}`;

      if (canReuseToolShadow(prev, original, optionsKey)) {
        try {
          const dispose = agent.ctx.tools.register(prev.shadow);
          nextEntries.set(toolName, { ...prev, dispose });
          reusedCount += 1;
          continue;
        } catch {
          releasedCount += 1;
          if (
            isSlimShellTarget(toolName) &&
            inPlaceByAgent !== undefined &&
            applyInPlaceToolPatch(original, (base) => slimToolDefinition(base, toolOptions))
          ) {
            nextPatched.add(original);
          }
          continue;
        }
      }

      if (prev !== undefined) releasedCount += 1;
      const slimmed = slimToolDefinition(original, toolOptions);
      if (slimmed === undefined) continue;
      try {
        const dispose = agent.ctx.tools.register(slimmed);
        nextEntries.set(toolName, {
          snapshot: captureToolShadowSource(original),
          optionsKey,
          shadow: slimmed,
          dispose,
        });
        registeredCount += 1;
      } catch {
        // 会话自有层已注册同名 shell 工具（如 bashInsteadOfPwsh 的 bash）时回退共享可逆原地补丁。
        if (
          isSlimShellTarget(toolName) &&
          inPlaceByAgent !== undefined &&
          applyInPlaceToolPatch(original, (base) => slimToolDefinition(base, toolOptions))
        ) {
          nextPatched.add(original);
        }
      }
    }

    if (nextEntries.size > 0) {
      shadows.set(agent, nextEntries);
    } else {
      shadows.delete(agent);
    }
    if (inPlaceByAgent !== undefined) {
      if (nextPatched.size > 0) {
        inPlaceByAgent.set(agent, nextPatched);
      } else {
        inPlaceByAgent.delete(agent);
      }
    }

    if (releasedCount > 0) {
      recordAgentOptimizationProbe(host, 'slimShadowsReleased', releasedCount);
    }
    if (registeredCount > 0) {
      recordAgentOptimizationProbe(host, 'slimShadowsRegistered', registeredCount);
    }
    if (reusedCount > 0) {
      recordAgentOptimizationProbe(host, 'slimShadowsReused', reusedCount);
    }
  });
}

/**
 * 插件启用时挂载已有与后续创建的会话，并在工具或开关变更时重同步；停用时释放全部影子与原地补丁。
 * @param ctx - 宿主上下文。
 * @param optionsSource - 可选静态开关或实时读取函数；缺省等价于 `{ slimToolSchema: true, parallelShell: false }`。
 */
export function apply(ctx: Context, optionsSource?: SlimToolSchemaOptionsSource): void {
  const host = ctx as unknown as HostContext;
  ctx.effect(() => {
    const shadows: SlimShadowMap = new Map();
    const inPlaceByAgent = new Map<AgentLike, Set<ToolDefinitionLike>>();
    let syncing = false;

    const currentOptions = (): SlimToolSchemaOptions => {
      const resolved = resolveShadowOptions(optionsSource);
      return { slimToolSchema: resolved.slim, parallelShell: resolved.parallelShell };
    };

    const withGuard = (fn: () => void): void => {
      if (syncing) return;
      syncing = true;
      try {
        fn();
      } finally {
        syncing = false;
      }
    };

    const syncAll = (): void => {
      withGuard(() => {
        const opts = currentOptions();
        for (const agent of host.agents.list()) {
          syncAgentShadows(host, agent, shadows, inPlaceByAgent, opts);
        }
      });
    };

    const onCreated = (payload: { readonly agent?: AgentLike }): void => {
      const agent = payload?.agent;
      if (agent === undefined) return;
      withGuard(() => {
        syncAgentShadows(host, agent, shadows, inPlaceByAgent, currentOptions());
      });
    };

    const onDisposed = (payload: { readonly agent?: AgentLike }): void => {
      const agent = payload?.agent;
      if (agent === undefined) return;
      withGuard(() => {
        releaseAgentShadows(host, agent, shadows, inPlaceByAgent);
      });
    };

    const onEvent = ctx.on as unknown as (
      event: string,
      listener: (...args: never[]) => unknown,
    ) => () => void;

    const offCapability = registerShellShadowHandler(host, {
      onSync: (targetAgent) => {
        if (targetAgent === undefined) {
          syncAll();
          return;
        }
        withGuard(() => {
          syncAgentShadows(
            host,
            targetAgent as AgentLike,
            shadows,
            inPlaceByAgent,
            currentOptions(),
          );
        });
      },
      onReleaseTool: (targetAgent, toolName) => {
        withGuard(() => {
          releaseSingleShadow(host, targetAgent as AgentLike, toolName, shadows, inPlaceByAgent);
        });
      },
    });
    const offCreated = onEvent('agent/created', onCreated as (...args: never[]) => unknown);
    const offDisposed = onEvent('agent/disposed', onDisposed as (...args: never[]) => unknown);
    const offTools = subscribeToolsChange(host, syncAll, 'slimToolSchema');

    syncAll();

    return () => {
      offCreated();
      offDisposed();
      offTools();
      withGuard(() => {
        for (const agent of [...new Set([...shadows.keys(), ...inPlaceByAgent.keys()])]) {
          releaseAgentShadows(host, agent, shadows, inPlaceByAgent);
        }
      });
      offCapability();
    };
  }, 'slim-tool-schema: scoped tool shadows');
}
