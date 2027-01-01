/**
 * 「更好的 grep & glob」能力：在每个会话作用域内用重新实现的 `glob` 与 `grep` 覆盖宿主定义，
 * 停用时恢复宿主工具。由 Agent 优化行按 `betterSearch` 选项装卸，升级核对与移除条件见 `packages/practical-tool-bundle/docs/known-risks.md`。
 */
import { importFromInstall } from '../host-modules.ts';
import {
  recordAgentOptimizationProbe,
  subscribeToolsChange,
  suppressToolsChange,
  type ToolsChangeEventHost,
} from '../tool-change-coordinator.ts';
import {
  canReuseToolShadow,
  captureToolShadowSource,
  resolveToolRegistration,
  type StableToolShadowEntry,
  type ToolRegistrationLookupLike,
} from '../tool-shadow-reuse.ts';
import type { Context } from '../types.ts';
import {
  createSearchTool,
  type HostSearchModule,
  SEARCH_TOOL_NAMES,
  type SearchDeps,
  type SearchToolDefinition,
} from './tools.ts';

/** 宿主搜索工具包名。 */
const HOST_SEARCH_PACKAGE = '@deepseek-ai/dsh-tool-fs-search';

/** 重新实现依赖的宿主导出函数。 */
const REQUIRED_EXPORTS = [
  'SearchError',
  'parseGlobArgs',
  'parseGrepArgs',
  'buildGlobCommand',
  'buildGrepCommand',
  'parseGrepMatches',
  'toWorkdirRelative',
  'runRipgrep',
] as const;

/** 单个 live Agent 的最小结构。 */
export interface SearchAgentLike {
  readonly ctx: {
    readonly tools: { register(definition: SearchToolDefinition): () => void };
  };
}

/** 宿主上下文的最小结构。 */
export interface SearchHostContext extends ToolsChangeEventHost {
  readonly agents: { list(): readonly SearchAgentLike[] };
  readonly tools: ToolRegistrationLookupLike<SearchToolDefinition>;
  readonly subprocess: unknown;
  readonly workingDirectory: { ensure(agent: object, signal: AbortSignal): Promise<string> };
  readonly logger?: { warn(message: string): void };
  on(event: string, listener: (...args: never[]) => unknown): () => void;
  effect(fn: () => () => void, label: string): unknown;
}

/** 每个会话的活跃影子表。 */
type ShadowMap = Map<SearchAgentLike, Map<string, StableToolShadowEntry<SearchToolDefinition>>>;

/** 校验宿主模块是否提供全部所需导出。 */
export function hostSearchModuleOf(module: unknown): HostSearchModule | undefined {
  if (typeof module !== 'object' || module === null) return undefined;
  const record = module as Record<string, unknown>;
  return REQUIRED_EXPORTS.every((key) => typeof record[key] === 'function')
    ? (module as HostSearchModule)
    : undefined;
}

/** 同步一个会话的 `glob` 与 `grep`：宿主定义未变时复用原对象，变更时重建。 */
function syncAgent(
  host: SearchHostContext,
  agent: SearchAgentLike,
  shadows: ShadowMap,
  deps: SearchDeps,
): void {
  suppressToolsChange(host, () => {
    const previous = shadows.get(agent);
    const next = new Map<string, StableToolShadowEntry<SearchToolDefinition>>();
    for (const toolName of SEARCH_TOOL_NAMES) {
      const prev = previous?.get(toolName);
      prev?.dispose();
      const source = resolveToolRegistration(host.tools, toolName, agent);
      const reused = canReuseToolShadow(prev, source, undefined) ? prev.shadow : undefined;
      const shadow = reused ?? (source === undefined ? undefined : createSearchTool(source, deps));
      let registered = false;
      if (source !== undefined && shadow !== undefined) {
        try {
          const dispose = agent.ctx.tools.register(shadow);
          next.set(toolName, {
            snapshot: captureToolShadowSource(source),
            optionsKey: undefined,
            shadow,
            dispose,
          });
          registered = true;
        } catch {
          // 会话作用域已存在同名私有工具时保留该工具。
        }
      }
      const kept = registered && reused !== undefined;
      if (kept) recordAgentOptimizationProbe(host, 'searchShadowsReused');
      else if (registered) recordAgentOptimizationProbe(host, 'searchShadowsRegistered');
      if (prev !== undefined && !kept) recordAgentOptimizationProbe(host, 'searchShadowsReleased');
    }
    if (next.size > 0) shadows.set(agent, next);
    else shadows.delete(agent);
  });
}

/** 释放一个会话的全部影子。 */
function releaseAgent(host: SearchHostContext, agent: SearchAgentLike, shadows: ShadowMap): void {
  const entries = shadows.get(agent);
  if (entries === undefined) return;
  shadows.delete(agent);
  recordAgentOptimizationProbe(host, 'searchShadowsReleased', entries.size);
  suppressToolsChange(host, () => {
    for (const entry of entries.values()) entry.dispose();
  });
}

/**
 * 为全部会话安装重新实现的搜索工具。
 * @param host - 宿主上下文。
 * @param module - 宿主搜索模块。
 * @param platform - 运行平台，缺省取当前进程。
 * @returns 恢复宿主工具的清理函数。
 */
export function installSearchTools(
  host: SearchHostContext,
  module: HostSearchModule,
  platform: NodeJS.Platform = process.platform,
): () => void {
  const shadows: ShadowMap = new Map();
  const deps: SearchDeps = {
    host: module,
    subprocess: host.subprocess,
    workdirOf: async (agent, signal) =>
      agent === undefined ? process.cwd() : host.workingDirectory.ensure(agent, signal),
    platform,
  };
  const syncAll = (): void => {
    for (const agent of host.agents.list()) syncAgent(host, agent, shadows, deps);
  };
  const onAgent =
    (handle: (agent: SearchAgentLike) => void) =>
    (payload: { readonly agent?: SearchAgentLike }): void => {
      if (payload?.agent !== undefined) handle(payload.agent);
    };

  const offCreated = host.on(
    'agent/created',
    onAgent((agent) => syncAgent(host, agent, shadows, deps)),
  );
  const offDisposed = host.on(
    'agent/disposed',
    onAgent((agent) => releaseAgent(host, agent, shadows)),
  );
  const offTools = subscribeToolsChange(host, syncAll, 'betterSearch');
  syncAll();

  return () => {
    offCreated();
    offDisposed();
    offTools();
    for (const agent of [...shadows.keys()]) releaseAgent(host, agent, shadows);
  };
}

/**
 * 加载宿主搜索模块并安装工具；模块缺失或导出不符时告警并保留宿主工具。
 * @param ctx - 宿主上下文。
 * @param _config - 能力配置，本能力没有配置项。
 * @param load - 宿主模块加载函数，测试可替换。
 */
export async function apply(
  ctx: Context,
  _config?: unknown,
  load: (specifier: string) => Promise<unknown> = importFromInstall,
): Promise<void> {
  const host = ctx as unknown as SearchHostContext;
  const module = hostSearchModuleOf(await load(HOST_SEARCH_PACKAGE));
  if (module === undefined) {
    host.logger?.warn(
      `better-search: ${HOST_SEARCH_PACKAGE} is unavailable or incompatible; keeping the host glob and grep`,
    );
    return;
  }
  host.effect(() => installSearchTools(host, module), 'better-search: scoped tools');
}
