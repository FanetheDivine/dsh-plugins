// fiber-settle 单元测试：覆盖 ACTIVE、PENDING、FAILED、DISPOSED 与无 settle 方法边界。
import { describe, expect, it } from 'vitest';

import { FIBER_STATE_FAILED, settleFiber } from '../src/fiber-settle.ts';

describe('settleFiber', () => {
  it('fiber 处于 ACTIVE 状态时正常返回', async () => {
    await expect(
      settleFiber({
        settle: async () => ({ state: 2 }),
      }),
    ).resolves.toBeUndefined();
  });

  it('fiber 因可选服务缺失停留在 PENDING 状态时不抛出异常', async () => {
    await expect(
      settleFiber({
        settle: async () => ({ state: 0 }),
      }),
    ).resolves.toBeUndefined();
  });

  it('fiber 处于 DISPOSED 状态时不抛出异常', async () => {
    await expect(
      settleFiber({
        settle: async () => ({ state: 4 }),
      }),
    ).resolves.toBeUndefined();
  });

  it('fiber 处于 FAILED 状态时抛出原始错误原因', async () => {
    const boom = new Error('sub-plugin failed');
    await expect(
      settleFiber({
        settle: async () => ({ state: FIBER_STATE_FAILED, reason: boom }),
      }),
    ).rejects.toBe(boom);
  });

  it('fiber 未提供 settle 方法或为 undefined 时安全返回', async () => {
    await expect(settleFiber({})).resolves.toBeUndefined();
    await expect(settleFiber(undefined)).resolves.toBeUndefined();
  });
});
