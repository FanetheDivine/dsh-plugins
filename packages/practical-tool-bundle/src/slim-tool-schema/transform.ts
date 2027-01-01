/**
 * 工具 Schema 与 Shell 并行安全纯变换：
 * 按选项移除 `bash`/`pwsh`/`edit`/`write` 的沙箱提权参数与 `bash`/`pwsh` 的 `description`/`workdir` 参数及引导句，
 * 并在启用 `parallelShell` 时为 `bash`/`pwsh` 设置并行安全分类函数。
 */
import { isRecord } from '../utils.ts';

/** `parallelShell` 开启时赋给 `bash`/`pwsh` 的并行安全分类常量函数。 */
export const PARALLEL_SHELL_CONCURRENCY_SAFE = (): boolean => true;

/** 工具定义变换选项：控制参数裁剪与 Shell 并行安全是否分别启用。 */
export interface ToolTransformOptions {
  /** 是否执行参数与描述裁剪，默认 `true`。 */
  readonly slim?: boolean;
  /** 是否将 `bash`/`pwsh` 设为并行安全，默认 `false`。 */
  readonly parallelShell?: boolean;
}

/** 非 shell 类的裁剪目标工具名。 */
export const SLIM_NON_SHELL_TOOL_NAMES = ['edit', 'write'] as const;

/** shell 类的裁剪目标工具名。 */
export const SLIM_SHELL_TOOL_NAMES = ['bash', 'pwsh'] as const;

/** 参与参数裁剪的目标工具名。 */
export const SLIM_TOOL_NAMES = [...SLIM_SHELL_TOOL_NAMES, ...SLIM_NON_SHELL_TOOL_NAMES] as const;

/** 目标工具名联合类型。 */
export type SlimToolName = (typeof SLIM_TOOL_NAMES)[number];

/** shell 目标工具名联合类型。 */
export type SlimShellToolName = (typeof SLIM_SHELL_TOOL_NAMES)[number];

/** 始终移除的沙箱提权参数名。 */
export const REMOVED_PARAMETERS = ['sandbox_permissions', 'justification'] as const;

/** 从 `bash` 与 `pwsh` 移除的命令描述参数名。 */
export const REMOVED_SHELL_DESCRIPTION_PARAMETERS = ['description'] as const;

/** 从 `bash` 与 `pwsh` 移除的工作目录参数名。 */
export const REMOVED_SHELL_WORKDIR_PARAMETERS = ['workdir'] as const;

/** `bash` 与 `pwsh` 合并移除的参数名集合。 */
export const SLIM_SHELL_REMOVED_PARAMETERS = [
  ...REMOVED_PARAMETERS,
  ...REMOVED_SHELL_DESCRIPTION_PARAMETERS,
  ...REMOVED_SHELL_WORKDIR_PARAMETERS,
] as const;

/** 匹配 `bash` 与 `pwsh` 顶层描述中的 `description` 参数顺序引导句。 */
const SHELL_DESCRIPTION_GUIDANCE_PATTERN =
  /(?:^|\s+)Provide\s+`description`\s+before\s+`command`\s+in\s+the\s+arguments\.?/gi;

/** 最小工具定义结构：保留全部运行时属性，仅读取与覆写 `description`、`parameters` 与回调。 */
export interface ToolDefinitionLike {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
  readonly [key: string]: unknown;
}

/** 校验工具名是否属于目标集合。 */
export function isSlimTarget(name: string): name is SlimToolName {
  return (SLIM_TOOL_NAMES as readonly string[]).includes(name);
}

/** 校验工具名是否属于 shell 目标集合。 */
export function isSlimShellTarget(name: string): name is SlimShellToolName {
  return (SLIM_SHELL_TOOL_NAMES as readonly string[]).includes(name);
}

/**
 * 从 `bash` / `pwsh` 工具顶层描述中移除 `Provide \`description\` before \`command\` in the arguments.` 引导句。
 * 无匹配时返回原串引用。
 */
export function stripShellDescriptionGuidance(description: string): string {
  if (description === '') return description;
  SHELL_DESCRIPTION_GUIDANCE_PATTERN.lastIndex = 0;
  if (!SHELL_DESCRIPTION_GUIDANCE_PATTERN.test(description)) return description;
  SHELL_DESCRIPTION_GUIDANCE_PATTERN.lastIndex = 0;
  return description
    .replace(SHELL_DESCRIPTION_GUIDANCE_PATTERN, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * 从 `bash` / `pwsh`（含替换后的 Git Bash）工具顶层描述中移除 `workdir` 相关引导句。
 * 无匹配时返回原串引用。
 */
export function stripWorkdirFromDescription(description: string): string {
  const cleaned = description
    .replace(/;\s*pass\s+`workdir`\s+instead\s+of\s+using\s+`cd`/gi, '')
    .replace(
      /\s*`workdir`\s+takes\s+a\s+native\s+Windows\s+path\s*\([^)]*\)\s*,?\s*(?:while\s+)?/gi,
      ' ',
    )
    .replace(/(?:^|\s)pass\s+`workdir`\s+instead\s+of\s+using\s+`cd`\.?/gi, '')
    .replace(/:\s{2,}/g, ': ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned;
}

/** 从运行时入参对象剥离残留的 `workdir` 字段，无残留时原样返回。 */
export function stripWorkdirFromArgs(args: unknown): unknown {
  if (!isRecord(args) || !Object.hasOwn(args, 'workdir')) return args;
  const cloned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    if (key === 'workdir') continue;
    cloned[key] = value;
  }
  return cloned;
}

/**
 * 剥离入参对象中无效的 `description` 字段（空串、纯空白串或非字符串）。
 * 非对象、未含该键或含有效非空字符串时原样返回原引用。
 */
export function stripInvalidDescriptionArg(args: unknown): unknown {
  if (!isRecord(args) || !Object.hasOwn(args, 'description')) return args;
  const value = args.description;
  if (typeof value === 'string' && value.trim().length > 0) return args;
  const cloned: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(args)) {
    if (key === 'description') continue;
    cloned[key] = entry;
  }
  return cloned;
}

/**
 * 裁剪参数对象的 `properties` 与 `required`，移除指定参数字段集合。
 * 无变更时返回原引用，便于调用方判断是否需要注册影子定义。
 */
export function stripParameters(
  parameters: Record<string, unknown>,
  removedKeys: readonly string[],
): Record<string, unknown> {
  if (removedKeys.length === 0) return parameters;
  let changed = false;
  let nextProperties = parameters.properties;
  if (isRecord(parameters.properties)) {
    const props = parameters.properties;
    const hasRemoved = removedKeys.some((key) => Object.hasOwn(props, key));
    if (hasRemoved) {
      const cloned: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(props)) {
        if (removedKeys.includes(key)) continue;
        cloned[key] = value;
      }
      nextProperties = cloned;
      changed = true;
    }
  }

  let nextRequired = parameters.required;
  if (Array.isArray(parameters.required)) {
    const filtered = parameters.required.filter(
      (item) => typeof item !== 'string' || !removedKeys.includes(item),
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

/**
 * 裁剪参数对象的 `properties` 与 `required`，移除沙箱提权字段。
 * 无变更时返回原引用，便于调用方判断是否需要注册影子定义。
 */
export function stripSandboxParameters(
  parameters: Record<string, unknown>,
): Record<string, unknown> {
  return stripParameters(parameters, REMOVED_PARAMETERS);
}

/** 构造 shell 回调包装：`execute`/`presentCall` 剥离 `workdir` 与无效 `description`，`presentResult` 仅剥离无效 `description`。 */
function wrapShellSanitizers(
  tool: Record<string, unknown>,
  descriptionStripped: boolean,
): Record<string, unknown> {
  const sanitizeArgs = (args: unknown): unknown => {
    const withoutWorkdir = stripWorkdirFromArgs(args);
    return descriptionStripped ? stripInvalidDescriptionArg(withoutWorkdir) : withoutWorkdir;
  };
  const wrapped: Record<string, unknown> = {};
  if (typeof tool.execute === 'function') {
    const origExecute = tool.execute as (args: unknown, exec?: unknown) => unknown;
    wrapped.execute = (args: unknown, exec?: unknown) => origExecute(sanitizeArgs(args), exec);
  }
  if (typeof tool.presentCall === 'function') {
    const origPresentCall = tool.presentCall as (args: unknown) => unknown;
    wrapped.presentCall = (args: unknown) => origPresentCall(sanitizeArgs(args));
  }
  if (descriptionStripped && typeof tool.presentResult === 'function') {
    const origPresentResult = tool.presentResult as (args: unknown, result: unknown) => unknown;
    wrapped.presentResult = (args: unknown, result: unknown) =>
      origPresentResult(stripInvalidDescriptionArg(args), result);
  }
  return wrapped;
}

/**
 * 生成变换后的工具定义副本；若无需变更则返回 `undefined`。
 * `slim` 开启时：`bash`/`pwsh` 移除沙箱提权、`description` 与 `workdir` 参数及顶层引导句，`edit`/`write` 移除沙箱提权参数。
 * `parallelShell` 开启时：`bash`/`pwsh` 设置 `isConcurrencySafe: PARALLEL_SHELL_CONCURRENCY_SAFE`。
 * @param tool - 原始工具定义。
 * @param options - 变换选项；缺省等价于 `{ slim: true, parallelShell: false }`。
 */
export function slimToolDefinition<T extends ToolDefinitionLike>(
  tool: T,
  options?: ToolTransformOptions,
): T | undefined {
  if (!isSlimTarget(tool.name)) return undefined;
  const applySlim = options?.slim ?? true;
  const isShell = isSlimShellTarget(tool.name);
  const applyParallel = isShell && options?.parallelShell === true;
  if (!applySlim && !applyParallel) return undefined;

  const nextParameters = applySlim
    ? isShell
      ? stripParameters(tool.parameters, SLIM_SHELL_REMOVED_PARAMETERS)
      : stripSandboxParameters(tool.parameters)
    : tool.parameters;
  const nextDescription =
    applySlim && isShell && typeof tool.description === 'string'
      ? stripShellDescriptionGuidance(stripWorkdirFromDescription(tool.description))
      : tool.description;
  const parametersChanged = nextParameters !== tool.parameters;
  const descriptionChanged = nextDescription !== tool.description;
  const parallelChanged =
    applyParallel && tool.isConcurrencySafe !== PARALLEL_SHELL_CONCURRENCY_SAFE;
  if (!parametersChanged && !descriptionChanged && !parallelChanged) {
    return undefined;
  }

  const descriptionStripped =
    applySlim &&
    isShell &&
    ((typeof tool.description === 'string' &&
      stripShellDescriptionGuidance(tool.description) !== tool.description) ||
      stripParameters(tool.parameters, REMOVED_SHELL_DESCRIPTION_PARAMETERS) !== tool.parameters);

  return {
    ...tool,
    description: nextDescription,
    parameters: nextParameters,
    ...(applySlim && isShell ? wrapShellSanitizers(tool, descriptionStripped) : {}),
    ...(applyParallel ? { isConcurrencySafe: PARALLEL_SHELL_CONCURRENCY_SAFE } : {}),
  };
}
