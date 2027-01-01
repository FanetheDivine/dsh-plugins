// Agent优化配置纯函数与边界测试：草稿构造、默认值补齐、开关顺序与差异写入计算。
import { describe, expect, it } from 'vitest';

import {
  AGENT_OPTIMIZATION_SWITCH_FIELDS,
  agentOptimizationConfigOps,
  agentOptimizationDraftFromConfig,
  DEFAULT_AGENT_OPTIMIZATION_DRAFT,
} from '../src/client/agent-optimization.tsx';

describe('配置草稿与差异写入', () => {
  it('开关顺序固定且 parallelShell 位于第 3 行 jobBackgroundWait 之后', () => {
    expect(AGENT_OPTIMIZATION_SWITCH_FIELDS).toEqual([
      'betterSearch',
      'changeWorkdir',
      'jobBackgroundWait',
      'parallelShell',
      'slimToolSchema',
      'bashInsteadOfPwsh',
    ]);
  });

  it('从宿主值生成草稿并按默认开启补齐缺省值', () => {
    expect(agentOptimizationDraftFromConfig(undefined)).toEqual(DEFAULT_AGENT_OPTIMIZATION_DRAFT);
    expect(agentOptimizationDraftFromConfig({})).toEqual(DEFAULT_AGENT_OPTIMIZATION_DRAFT);
    expect(DEFAULT_AGENT_OPTIMIZATION_DRAFT.parallelShell).toBe(true);
    expect(
      agentOptimizationDraftFromConfig({
        slimToolSchema: false,
        parallelShell: false,
        jobBackgroundWait: true,
        bashInsteadOfPwsh: false,
        changeWorkdir: false,
        betterSearch: false,
        bashPath: 'C:\\Git\\bin\\bash.exe',
      }),
    ).toEqual({
      slimToolSchema: false,
      parallelShell: false,
      jobBackgroundWait: true,
      bashInsteadOfPwsh: false,
      changeWorkdir: false,
      betterSearch: false,
      bashPath: 'C:\\Git\\bin\\bash.exe',
    });
  });

  it('只提交差异字段并区分 set 与 unset', () => {
    const baseline = agentOptimizationDraftFromConfig({
      slimToolSchema: true,
      parallelShell: true,
      jobBackgroundWait: true,
      bashInsteadOfPwsh: true,
      changeWorkdir: true,
      betterSearch: true,
      bashPath: 'C:\\Git\\bin\\bash.exe',
    });
    expect(agentOptimizationConfigOps(baseline, baseline)).toEqual([]);
    expect(agentOptimizationConfigOps({ ...baseline, parallelShell: false }, baseline)).toEqual([
      { op: 'set', path: ['parallelShell'], value: false },
    ]);
    expect(
      agentOptimizationConfigOps(
        {
          slimToolSchema: false,
          parallelShell: false,
          jobBackgroundWait: false,
          bashInsteadOfPwsh: false,
          changeWorkdir: false,
          betterSearch: false,
          bashPath: '',
        },
        baseline,
      ),
    ).toEqual([
      { op: 'set', path: ['betterSearch'], value: false },
      { op: 'set', path: ['changeWorkdir'], value: false },
      { op: 'set', path: ['jobBackgroundWait'], value: false },
      { op: 'set', path: ['parallelShell'], value: false },
      { op: 'set', path: ['slimToolSchema'], value: false },
      { op: 'set', path: ['bashInsteadOfPwsh'], value: false },
      { op: 'unset', path: ['bashPath'] },
    ]);
    expect(
      agentOptimizationConfigOps(
        { ...baseline, bashPath: '  D:\\Git\\bin\\bash.exe  ' },
        { ...baseline, bashPath: '' },
      ),
    ).toEqual([{ op: 'set', path: ['bashPath'], value: 'D:\\Git\\bin\\bash.exe' }]);
  });

  it('仅空白符的 bashPath 与空字符串视为等价且不产生冗余 unset', () => {
    const baseline = agentOptimizationDraftFromConfig({ bashPath: '' });
    expect(agentOptimizationConfigOps({ ...baseline, bashPath: '   ' }, baseline)).toEqual([]);
  });
});
