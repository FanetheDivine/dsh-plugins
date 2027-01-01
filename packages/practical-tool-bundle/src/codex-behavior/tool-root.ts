/**
 * 简洁模式预设作用域工具根注册表：通过 `ctx.tools.setRoot()` 仅对 `preset-lite` 会话覆写目标工具的 `description`。
 * 使用 `WeakMap` 缓存带实时属性访问器的包装对象，保证声明与执行引用稳定，并兼容 `agent-optimization` 影子、原地补丁与宿主 `exec-host-policy`。
 */

import { resolveLiteToolDescription } from './tool-descriptions.ts';

/** 工具根注册表处理的最小工具定义结构。 */
export interface LiteToolDefinitionLike {
  readonly name: string;
  readonly description: string;
  readonly parameters?: Record<string, unknown>;
  readonly execute?: (args: unknown, exec?: unknown) => unknown;
  readonly presentCall?: (args: unknown) => unknown;
  readonly presentResult?: (args: unknown, result: unknown) => unknown;
  readonly [key: string]: unknown;
}

/** 被根注册表包含的工具来源视图（如宿主 `tools.registrations`）。 */
export interface LiteToolSourceLike {
  get(name: string, scope?: object): LiteToolDefinitionLike | undefined;
  getAll(scope?: object): readonly LiteToolDefinitionLike[];
}

/** 宿主 `ctx.tools.setRoot()` 接收的根注册表最小契约。 */
export interface LiteToolRegistryLike {
  register(tool: LiteToolDefinitionLike): () => void;
  include(source: LiteToolSourceLike): () => void;
  get(name: string, scope?: object): LiteToolDefinitionLike | undefined;
  getAll(scope?: object): LiteToolDefinitionLike[];
}

/** 需要保持实时 getter/setter 双向转发的动态字段（便于原地补丁与装饰器同步）。 */
const LIVE_FORWARDED_FIELDS = ['parameters', 'execute', 'presentCall', 'presentResult'] as const;

/** 无论底层对象初始是否声明，均需始终实时双向转发的调度器元数据字段。 */
const ALWAYS_LIVE_FORWARDED_FIELDS = ['isConcurrencySafe'] as const;

/** 安全写回底层对象字段；目标冻结或属性不可写时静默忽略。 */
function tryWriteField(target: Record<string, unknown>, key: string, value: unknown): void {
  if (Object.isFrozen(target)) return;
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  if (descriptor !== undefined) {
    if (descriptor.writable === true || typeof descriptor.set === 'function') {
      target[key] = value;
    }
    return;
  }
  if (Object.isExtensible(target)) {
    target[key] = value;
  }
}

/**
 * 为命中覆写表的底层工具定义构造轻量包装对象：
 * - `description` 实时解析简洁模式描述，写入时透传到底层对象；
 * - 底层自有 `parameters`/`execute`/`presentCall`/`presentResult` 保持实时双向转发，
 *   兼容宿主 `copyDefinition` 描述符复制及插件原地补丁。
 * @param target - 底层工具定义对象。
 */
export function wrapLiteToolDefinition<T extends LiteToolDefinitionLike>(target: T): T {
  const mutableTarget = target as Record<string, unknown>;
  const descriptors: PropertyDescriptorMap = Object.getOwnPropertyDescriptors(target);

  descriptors.description = {
    enumerable: true,
    configurable: true,
    get: () => resolveLiteToolDescription(target) ?? String(mutableTarget.description ?? ''),
    set: (value: unknown) => {
      tryWriteField(mutableTarget, 'description', value);
    },
  };

  for (const field of LIVE_FORWARDED_FIELDS) {
    if (!Object.hasOwn(target, field)) continue;
    descriptors[field] = {
      enumerable: true,
      configurable: true,
      get: () => mutableTarget[field],
      set: (value: unknown) => {
        tryWriteField(mutableTarget, field, value);
      },
    };
  }

  for (const field of ALWAYS_LIVE_FORWARDED_FIELDS) {
    descriptors[field] = {
      enumerable: true,
      configurable: true,
      get: () => mutableTarget[field],
      set: (value: unknown) => {
        tryWriteField(mutableTarget, field, value);
      },
    };
  }

  return Object.create(Object.getPrototypeOf(target), descriptors) as T;
}

/**
 * 创建简洁模式预设作用域的工具描述根注册表。
 * 命中覆写表的工具按底层对象引用缓存在 `WeakMap` 中，未命中工具原样透传。
 */
export function createLiteToolDescriptionRegistry(): LiteToolRegistryLike {
  const ownTools = new Map<string, LiteToolDefinitionLike>();
  const inclusions = new Set<LiteToolSourceLike>();
  const wrappers = new WeakMap<object, LiteToolDefinitionLike>();

  const project = (tool: LiteToolDefinitionLike): LiteToolDefinitionLike => {
    if (resolveLiteToolDescription(tool) === undefined) return tool;
    let wrapped = wrappers.get(tool);
    if (wrapped === undefined) {
      wrapped = wrapLiteToolDefinition(tool);
      wrappers.set(tool, wrapped);
    }
    return wrapped;
  };

  return {
    register(tool: LiteToolDefinitionLike): () => void {
      ownTools.set(tool.name, tool);
      return () => {
        if (ownTools.get(tool.name) === tool) {
          ownTools.delete(tool.name);
        }
      };
    },
    include(source: LiteToolSourceLike): () => void {
      inclusions.add(source);
      return () => {
        inclusions.delete(source);
      };
    },
    get(name: string, scope?: object): LiteToolDefinitionLike | undefined {
      const owned = ownTools.get(name);
      if (owned !== undefined) return project(owned);
      for (const source of inclusions) {
        const found = source.get(name, scope);
        if (found !== undefined) return project(found);
      }
      return undefined;
    },
    getAll(scope?: object): LiteToolDefinitionLike[] {
      const merged = new Map<string, LiteToolDefinitionLike>();
      for (const source of inclusions) {
        for (const tool of source.getAll(scope)) {
          merged.set(tool.name, tool);
        }
      }
      for (const [name, tool] of ownTools) {
        merged.set(name, tool);
      }
      const list: LiteToolDefinitionLike[] = [];
      for (const tool of merged.values()) {
        list.push(project(tool));
      }
      return list;
    },
  };
}
