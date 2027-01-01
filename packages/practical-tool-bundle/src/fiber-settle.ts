/**
 * Cordis fiber 等待辅助：使用 `fiber.settle()` 替代已弃用的 `fiber.await()`，
 * 在子插件失败时抛出原始错误原因，对缺失可选服务的 `PENDING` 状态安全放行。
 */

/** Cordis `FiberState.FAILED` 对应枚举序号（const enum 无运行时对象）。 */
export const FIBER_STATE_FAILED = 3;

/** `fiber.settle()` 返回的最小稳定态快照。 */
export interface SettledFiberSnapshot {
  readonly state: number;
  readonly reason?: unknown;
}

/** 支持 `settle()` 的最小 fiber 视图。 */
export interface SettleableFiber {
  settle?(): Promise<SettledFiberSnapshot>;
}

/** 等待子插件 fiber 稳定；仅在进入 `FAILED` 状态时抛出 `reason`。 */
export async function settleFiber(fiber: SettleableFiber | undefined): Promise<void> {
  if (fiber?.settle === undefined) return;
  const settled = await fiber.settle();
  if (settled.state === FIBER_STATE_FAILED) {
    throw settled.reason;
  }
}
