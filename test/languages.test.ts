import { describe, expect, it } from 'vitest';
import { LANGUAGES, alignmentFor, isRtl, normalizeLanguage, targetLanguages } from '../src/shared/languages';

describe('languages', () => {
  it('lists the 30 languages LocIn supports', () => {
    expect(LANGUAGES.map((l) => l.code)).toEqual([
      'en', 'tr', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'zh', 'zh-Hant', 'ar', 'ru', 'nl', 'pl',
      'sv', 'da', 'nb', 'fi', 'cs', 'uk', 'el', 'ro', 'hu', 'he', 'hi', 'id', 'th', 'vi', 'ms',
    ]);
  });

  it('normalizes regional and cased codes', () => {
    expect(normalizeLanguage('pt-BR')).toBe('pt');
    expect(normalizeLanguage('zh_Hans')).toBe('zh');
    expect(normalizeLanguage(' DE ')).toBe('de');
    expect(normalizeLanguage('sv')).toBe('sv');
    expect(normalizeLanguage('zh-Hant')).toBe('zh-Hant');
    expect(normalizeLanguage('zh_TW')).toBe('zh-Hant');
    expect(normalizeLanguage('no')).toBe('nb');
    expect(normalizeLanguage('xx')).toBeNull();
    expect(normalizeLanguage('')).toBeNull();
  });

  it('builds target lists: supported, unique, no source, in LocIn order', () => {
    expect(targetLanguages(['fr', 'de-DE', 'en', 'xx', 'de', 'ar'], 'en')).toEqual(['fr', 'de', 'ar']);
    expect(targetLanguages(['en'], 'en-US')).toEqual([]);
  });

  it('knows Arabic and Hebrew are right to left', () => {
    expect(isRtl('ar')).toBe(true);
    expect(isRtl('he')).toBe(true);
    expect(isRtl('de')).toBe(false);
  });

  it('right-aligns left-aligned text only for RTL languages', () => {
    expect(alignmentFor('ar', 'LEFT')).toBe('RIGHT');
    expect(alignmentFor('ar', 'CENTER')).toBe('CENTER');
    expect(alignmentFor('ar', 'JUSTIFIED')).toBe('JUSTIFIED');
    expect(alignmentFor('de', 'LEFT')).toBe('LEFT');
  });
});
