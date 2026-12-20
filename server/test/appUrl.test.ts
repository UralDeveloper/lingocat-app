import { describe, expect, it } from 'vitest';
import { appUrl } from '../src/bot.js';
import type { Config } from '../src/config.js';

const mk = (webappUrl: string) => ({ webappUrl }) as Config;

describe('адрес Mini App под подпутём', () => {
  it('сохраняет подпуть и добавляет page=admin', () => {
    const base = 'https://9-247-58-109.sslip.io:8443/tgLang/';
    expect(appUrl(mk(base))).toBe(base);
    expect(appUrl(mk(base), true)).toBe(`${base}?page=admin`);
  });
  it('http и пустой адрес не принимаются', () => {
    expect(appUrl(mk('http://example.com/'))).toBeNull();
    expect(appUrl(mk(''))).toBeNull();
  });
});
