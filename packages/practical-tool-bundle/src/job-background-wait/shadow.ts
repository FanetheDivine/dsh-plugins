/**
 * `job_output` 作用域影子同步：移除 `wait` 与 `timeout_ms` 参数、替换为精简描述并在执行前剥离越界等待参数。
 * 通过 `tools.registered()` 覆盖原生预设与 PTC 预设；导出纯变换函数与生命周期挂载函数供入口与测试使用。
 */
import {
  recordAgentOptimizationProbe,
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
import { isRecord } from '../utils.ts';
import {
  JOB_OUTPUT_DESCRIPTION,
  JOB_OUTPUT_TOOL_NAME,
  REMOVED_JOB_OUTPUT_PARAMETERS,
} from './rule.ts';

/** 最小工具定义结构：保留全部运行时属性，仅读取与覆写描述、参数与调用包装。 */
export interface JobToolDefinitionLike {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
  readonly execute?: (args: unknown, exec?: unknown) => unknown;
  readonly presentCall?: (args: unknown) => unknown;
  readonly [key: string]: unknown;
}

/** 宿主工具服务用到的最小方法集。 */
export interface JobToolsServiceLike extends ToolRegistrationLookupLike<JobToolDefinitionLike> {
  register(definition: JobToolDefinitionLike): () => void;
}

/** 单个 live Agent 暴露的最小结构。 */
export interface JobAgentLike {
  readonly id: string;
  readonly ctx: Context & { readonly tools: JobToolsServiceLike };
}

/** Agent 注册表用到的最小方法集。 */
export interface JobAgentRegistryLike {
  list(): readonly JobAgentLike[];
}

/** 影子同步所需的宿主上下文子集。 */
export interface JobShadowHostContext {
  readonly tools: JobToolsServiceLike;
  readonly agents: JobAgentRegistryLike;
  on(event: string, listener: (...args: never[]) => unknown): () => void;
}

/** 移除 `parameters` 中 `properties` 与 `required` 的 `wait` 与 `timeout_ms` 字段。 */
export function stripWaitParameters(parameters: Record<string, unknown>): Record<string, unknown> {
  let changed = false;
  let nextProperties = parameters.properties;
  if (isRecord(parameters.properties)) {
    const props = parameters.properties;
    const hasRemoved = REMOVED_JOB_OUTPUT_PARAMETERS.some((key) => Object.hasOwn(props, key));
    if (hasRemoved) {
      const cloned: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(props)) {
        if ((REMOVED_JOB_OUTPUT_PARAMETERS as readonly string[]).includes(key)) continue;
        cloned[key] = value;
      }
      nextProperties = cloned;
      changed = true;
    }
  }

  let nextRequired = parameters.required;
  if (Array.isArray(parameters.required)) {
    const filtered = parameters.required.filter(
      (item) =>
        typeof item !== 'string' ||
        !(REMOVED_JOB_OUTPUT_PARAMETERS as readonly string[]).includes(item),
    );
    if (filtered.length !== parameters.required.length) {
      nextRequired = filtered;
      changed = true;
    }
  }

  if (!changed) return parameters;
  return {
    ...parameters,
    ...(nextProperties !== undefined ? { properties: nextProperties } : {}),
    ...(nextRequired !== undefined ? { required: nextRequired } : {}),
  };
}

/** 剥离调用参数中的 `wait` 与 `timeout_ms` 字段；不含这两个键时原样返回。 */
export function stripWaitArgs(args: unknown): unknown {
  if (!isRecord(args)) return args;
  const hasRemoved = REMOVED_JOB_OUTPUT_PARAMETERS.some((key) => Object.hasOwn(args, key));
  if (!hasRemoved) return args;
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    if ((REMOVED_JOB_OUTPUT_PARAMETERS as readonly string[]).includes(key)) continue;
    sanitized[key] = value;
  }
  return sanitized;
}

/** 生成精简后的 `job_output` 影子定义，非目标工具返回 `undefined`。 */
export function slimJobOutputDefinition<T extends JobToolDefinitionLike>(tool: T): T | undefined {
  if (tool.name !== JOB_OUTPUT_TOOL_NAME) return undefined;
  const nextParameters = stripWaitParameters(tool.parameters);
  const originalExecute = tool.execute;
  const originalPresentCall = tool.presentCall;
  return {
    ...tool,
    description: JOB_OUTPUT_DESCRIPTION,
    parameters: nextParameters,
    ...(typeof originalExecute === 'function'
      ? {
          execute: (args: unknown, exec?: unknown) => originalExecute(stripWaitArgs(args), exec),
        }
      : {}),
    ...(typeof originalPresentCall === 'function'
      ? {
          presentCall: (args: unknown) => originalPresentCall(stripWaitArgs(args)),
        }
      : {}),
  };
}

/** 单个会话维护的 `job_output` 稳定影子表类型。 */
export type JobShadowMap = Map<JobAgentLike, StableToolShadowEntry<JobToolDefinitionLike>>;

/** 解析指定会话底层可见的 `job_output` 定义，优先走 `getRegistration()` 以同时支持原生与 PTC 预设。 */
export function resolveJobOutput(
  tools: JobToolsServiceLike,
  agent: JobAgentLike,
): JobToolDefinitionLike | undefined {
  return resolveToolRegistration(tools, JOB_OUTPUT_TOOL_NAME, agent);
}

/** 释放某个会话的活跃 `job_output` 影子。 */
function releaseAgentShadow(
  host: JobShadowHostContext,
  agent: JobAgentLike,
  shadows: JobShadowMap,
): void {
  const entry = shadows.get(agent);
  if (entry === undefined) return;
  shadows.delete(agent);
  recordAgentOptimizationProbe(host, 'jobShadowsReleased', 1);
  suppressToolsChange(host, () => {
    entry.dispose();
  });
}

/** 为单个 live Agent 同步 `job_output` 影子：底层定义未变时复用原影子对象实例，变更时重建。 */
export function syncAgentJobOutput(
  host: JobShadowHostContext,
  agent: JobAgentLike,
  shadows: JobShadowMap,
): void {
  suppressToolsChange(host, () => {
    const prev = shadows.get(agent);
    if (prev !== undefined) {
      shadows.delete(agent);
      prev.dispose();
    }

    const original = resolveJobOutput(host.tools, agent);
    if (original === undefined) {
      if (prev !== undefined) recordAgentOptimizationProbe(host, 'jobShadowsReleased', 1);
      return;
    }

    if (canReuseToolShadow(prev, original, undefined)) {
      try {
        const dispose = agent.ctx.tools.register(prev.shadow);
        shadows.set(agent, { ...prev, dispose });
        recordAgentOptimizationProbe(host, 'jobShadowsReused', 1);
      } catch {
        recordAgentOptimizationProbe(host, 'jobShadowsReleased', 1);
      }
      return;
    }

    if (prev !== undefined) recordAgentOptimizationProbe(host, 'jobShadowsReleased', 1);
    const slimmed = slimJobOutputDefinition(original);
    if (slimmed === undefined) return;
    try {
      const dispose = agent.ctx.tools.register(slimmed);
      shadows.set(agent, {
        snapshot: captureToolShadowSource(original),
        optionsKey: undefined,
        shadow: slimmed,
        dispose,
      });
      recordAgentOptimizationProbe(host, 'jobShadowsRegistered', 1);
    } catch {
      // 会话作用域已存在同名私有工具时跳过，避免注册冲突。
    }
  });
}

/** 挂载所有 live Agent 的 `job_output` 影子同步监听，返回卸载清理函数。 */
export function installJobOutputShadows(host: JobShadowHostContext): () => void {
  const shadows: JobShadowMap = new Map();
  let syncing = false;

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
      for (const agent of host.agents.list()) {
        syncAgentJobOutput(host, agent, shadows);
      }
    });
  };

  const onCreated = (payload: { readonly agent?: JobAgentLike }): void => {
    const agent = payload?.agent;
    if (agent === undefined) return;
    withGuard(() => {
      syncAgentJobOutput(host, agent, shadows);
    });
  };

  const onDisposed = (payload: { readonly agent?: JobAgentLike }): void => {
    const agent = payload?.agent;
    if (agent === undefined) return;
    withGuard(() => {
      releaseAgentShadow(host, agent, shadows);
    });
  };

  const offCreated = host.on('agent/created', onCreated as (...args: never[]) => unknown);
  const offDisposed = host.on('agent/disposed', onDisposed as (...args: never[]) => unknown);
  const offTools = subscribeToolsChange(host, syncAll, 'jobBackgroundWait');

  syncAll();

  return () => {
    offCreated();
    offDisposed();
    offTools();
    withGuard(() => {
      for (const agent of [...shadows.keys()]) {
        releaseAgentShadow(host, agent, shadows);
      }
    });
  };
}
