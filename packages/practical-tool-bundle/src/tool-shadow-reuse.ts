/**
 * 共享工具影子复用纯逻辑：统一通过 `getRegistration()` 读取底层原始注册，
 * 并基于源对象与核心字段快照判定重同步时是否可复用既有影子对象引用。
 */

/** 支持底层注册查询的工具服务最小接口。 */
export interface ToolRegistrationLookupLike<T> {
  get(name: string, scope?: object): T | undefined;
  getRegistration?(name: string, scope?: object): T | undefined;
  registered?(name: string, scope?: object): T | undefined;
}

/** 影子构建所依赖的底层源对象与核心字段引用快照；影子读取的宿主字段都需列入。 */
export interface ToolShadowSourceSnapshot<T extends object> {
  readonly source: T;
  readonly description: unknown;
  readonly parameters: unknown;
  readonly execute: unknown;
  readonly presentCall: unknown;
  readonly presentResult: unknown;
  readonly output: unknown;
  readonly isConcurrencySafe: unknown;
}

/** 一条活跃作用域影子的源快照、选项键、已注册对象引用与释放回调。 */
export interface StableToolShadowEntry<T extends object, O = undefined> {
  readonly snapshot: ToolShadowSourceSnapshot<T>;
  readonly optionsKey: O;
  readonly shadow: T;
  readonly dispose: () => void;
}

/**
 * 优先通过 `getRegistration()` 读取未经过 `setRoot()`/`setHosts()` 包装的原始工具定义。
 * 缺失时依次回退 `registered()` 与 `get()`；高优先级接口返回 `undefined` 时直接视为不可见。
 */
export function resolveToolRegistration<T>(
  tools: ToolRegistrationLookupLike<T>,
  toolName: string,
  scope?: object,
): T | undefined {
  if (typeof tools.getRegistration === 'function') {
    return tools.getRegistration(toolName, scope);
  }
  if (typeof tools.registered === 'function') {
    return tools.registered(toolName, scope);
  }
  return tools.get(toolName, scope);
}

/** 捕获底层原始工具对象及其核心字段的引用快照。 */
export function captureToolShadowSource<T extends object>(source: T): ToolShadowSourceSnapshot<T> {
  const record = source as Record<string, unknown>;
  return {
    source,
    description: record.description,
    parameters: record.parameters,
    execute: record.execute,
    presentCall: record.presentCall,
    presentResult: record.presentResult,
    output: record.output,
    isConcurrencySafe: record.isConcurrencySafe,
  };
}

/** 判断当前底层工具对象与已捕获源快照是否在对象引用及核心字段上完全一致。 */
export function isSameToolShadowSource<T extends object>(
  snapshot: ToolShadowSourceSnapshot<T>,
  current: T,
): boolean {
  if (snapshot.source !== current) return false;
  const record = current as Record<string, unknown>;
  return (
    snapshot.description === record.description &&
    snapshot.parameters === record.parameters &&
    snapshot.execute === record.execute &&
    snapshot.presentCall === record.presentCall &&
    snapshot.presentResult === record.presentResult &&
    snapshot.output === record.output &&
    snapshot.isConcurrencySafe === record.isConcurrencySafe
  );
}

/** 判断既有作用域影子条目在当前底层定义与选项键下是否可直接复用原影子对象实例。 */
export function canReuseToolShadow<T extends object, O>(
  entry: StableToolShadowEntry<T, O> | undefined,
  current: T | undefined,
  optionsKey: O,
): entry is StableToolShadowEntry<T, O> {
  return (
    entry !== undefined &&
    current !== undefined &&
    entry.optionsKey === optionsKey &&
    isSameToolShadowSource(entry.snapshot, current)
  );
}
