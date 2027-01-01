// 「简洁模式」配置纯函数与边界测试：槽位键、草稿构造、默认值补齐与差异写入计算。
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_LITE_PRESET_DRAFT,
  LITE_PRESET_ROW_CONFIG_KEY,
  litePresetConfigOps,
  litePresetDraftFromConfig,
} from '../src/client/lite-preset.tsx';

describe('简洁模式配置草稿与差异写入', () => {
  it('槽位键指向本包 preset-lite 行', () => {
    expect(LITE_PRESET_ROW_CONFIG_KEY).toBe('dsh-plugin-practical-tool-bundle#preset-lite');
  });

  it('从宿主值生成草稿并按默认开启补齐缺省值与非法值', () => {
    expect(litePresetDraftFromConfig(undefined)).toEqual(DEFAULT_LITE_PRESET_DRAFT);
    expect(litePresetDraftFromConfig(null)).toEqual(DEFAULT_LITE_PRESET_DRAFT);
    expect(litePresetDraftFromConfig('invalid')).toEqual(DEFAULT_LITE_PRESET_DRAFT);
    expect(litePresetDraftFromConfig({})).toEqual(DEFAULT_LITE_PRESET_DRAFT);
    expect(litePresetDraftFromConfig({ subagent: false, web: 'invalid' })).toEqual({
      subagent: false,
      web: true,
    });
    expect(litePresetDraftFromConfig({ subagent: 0, web: false })).toEqual({
      subagent: true,
      web: false,
    });
  });

  it('只提交差异字段，无变更时返回空列表', () => {
    const baseline = litePresetDraftFromConfig({ subagent: true, web: true });
    expect(litePresetConfigOps(baseline, baseline)).toEqual([]);
    expect(litePresetConfigOps({ subagent: false, web: true }, baseline)).toEqual([
      { op: 'set', path: ['subagent'], value: false },
    ]);
    expect(litePresetConfigOps({ subagent: true, web: false }, baseline)).toEqual([
      { op: 'set', path: ['web'], value: false },
    ]);
    expect(litePresetConfigOps({ subagent: false, web: false }, baseline)).toEqual([
      { op: 'set', path: ['subagent'], value: false },
      { op: 'set', path: ['web'], value: false },
    ]);
  });
});
