// 插件入口与国际化单元测试：验证宿主导出契约、前端字典注册与卸载以及中英文元数据完整性。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Context } from '@deepseek-ai/cordis';
import { describe, expect, it, vi } from 'vitest';

import { apply as applyClient } from '../src/client/index.ts';
import { en, NS, zh } from '../src/client/locales.ts';
import { PLUGIN_NAME } from '../src/constants.ts';
import { apply as applyHost, Config, inject, name } from '../src/index.ts';

/** 包根目录。 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 不允许出现在 locale 资源中的不可见字符（零宽空格与 BOM）。 */
const FORBIDDEN_INVISIBLE = /[\u200B\uFEFF]/;

/** 读取并解析指定语言的包元数据 JSON。 */
function readLocaleMeta(lang: 'zh' | 'en'): {
  raw: string;
  meta: { title?: unknown; description?: unknown };
} {
  const raw = readFileSync(path.join(ROOT, 'locale', `${lang}.json`), 'utf8');
  const parsed = JSON.parse(raw) as { meta?: { title?: unknown; description?: unknown } };
  return { raw, meta: parsed.meta ?? {} };
}

describe('宿主入口契约', () => {
  it('导出与包名一致的 name、空 inject、对象 Config 与无副作用激活的 apply', () => {
    expect(name).toBe(PLUGIN_NAME);
    expect(name).toBe('dsh-plugin-git-gui');
    expect(inject).toEqual([]);
    expect(Config).toBeDefined();

    const info = vi.fn();
    const ctx = { logger: { info } } as unknown as Context;
    expect(() => applyHost(ctx)).not.toThrow();
    expect(info).toHaveBeenCalledTimes(1);
  });
});

describe('浏览器入口与前端字典', () => {
  it('locale 服务就绪时注册中英双语字典并在释放 effect 时注销', () => {
    const disposeLocale = vi.fn();
    const register = vi.fn(() => disposeLocale);
    const cleanups: Array<() => void> = [];

    const scoped = {
      locale: { register },
      effect: (factory: () => () => void) => {
        cleanups.push(factory());
      },
    };
    const injectMock = vi.fn((deps: string[], callback: (c: typeof scoped) => void) => {
      if (deps.includes('locale')) callback(scoped);
    });

    applyClient({ inject: injectMock } as unknown as Context);

    expect(injectMock).toHaveBeenCalledWith(['locale'], expect.any(Function));
    expect(register).toHaveBeenCalledWith(NS, { zh, en });
    expect(cleanups).toHaveLength(1);

    cleanups[0]?.();
    expect(disposeLocale).toHaveBeenCalledTimes(1);
  });

  it('前端中英字典键集完全一致且不含空值或不可见字符', () => {
    const zhKeys = Object.keys(zh).sort();
    const enKeys = Object.keys(en).sort();
    expect(enKeys).toEqual(zhKeys);
    expect(zhKeys.length).toBeGreaterThan(0);

    for (const key of zhKeys) {
      const zhVal = zh[key as keyof typeof zh];
      const enVal = en[key as keyof typeof en];
      expect(zhVal.trim().length).toBeGreaterThan(0);
      expect(enVal.trim().length).toBeGreaterThan(0);
      expect(FORBIDDEN_INVISIBLE.test(zhVal)).toBe(false);
      expect(FORBIDDEN_INVISIBLE.test(enVal)).toBe(false);
    }
  });
});

describe('包级元数据资源（locale/*.json）', () => {
  it.each(['zh', 'en'] as const)(
    'locale/%s.json 提供有效 title 与 description 且无不可见字符',
    (lang) => {
      const { raw, meta } = readLocaleMeta(lang);
      expect(FORBIDDEN_INVISIBLE.test(raw)).toBe(false);
      expect(typeof meta.title).toBe('string');
      expect(typeof meta.description).toBe('string');
      expect((meta.title as string).trim().length).toBeGreaterThan(0);
      expect((meta.description as string).trim().length).toBeGreaterThan(0);
    },
  );
});
