import { describe, expect, it } from 'vitest';
import { closestStyle, fallbackFamily, scriptOf, weightOf } from '../src/shared/fonts';

describe('scriptOf', () => {
  it('finds the script from the characters', () => {
    expect(scriptOf('สวัสดี', 'th')).toBe('thai');
    expect(scriptOf('नमस्ते', 'hi')).toBe('devanagari');
    expect(scriptOf('שלום', 'he')).toBe('hebrew');
    expect(scriptOf('مرحبا', 'ar')).toBe('arabic');
    expect(scriptOf('안녕하세요', 'ko')).toBe('kr');
    expect(scriptOf('こんにちは', 'ja')).toBe('jp');
  });

  it('uses the language to tell Han text apart', () => {
    expect(scriptOf('设置', 'zh')).toBe('sc');
    expect(scriptOf('設定', 'zh-Hant')).toBe('tc');
    expect(scriptOf('設定', 'zh-TW')).toBe('tc');
    expect(scriptOf('設定', 'ja')).toBe('jp');
    expect(scriptOf('設定', 'ko')).toBe('kr');
  });

  it('needs nothing for Latin, Cyrillic and Greek, or a few Latin words in the text', () => {
    for (const t of ['Einstellungen', 'Настройки', 'Ρυθμίσεις', 'Cài đặt', '']) expect(scriptOf(t, 'de')).toBeNull();
    expect(scriptOf('LocIn の設定', 'ja')).toBe('jp');
  });
});

describe('fallbackFamily', () => {
  it('moves a Latin font to the Noto family of the script', () => {
    expect(fallbackFamily('สวัสดี', 'th', 'Inter')).toBe('Noto Sans Thai');
    expect(fallbackFamily('नमस्ते', 'hi', 'Inter')).toBe('Noto Sans Devanagari');
    expect(fallbackFamily('שלום', 'he', 'Inter')).toBe('Noto Sans Hebrew');
    expect(fallbackFamily('مرحبا', 'ar', 'Inter')).toBe('Noto Sans Arabic');
    expect(fallbackFamily('设置', 'zh', 'Inter')).toBe('Noto Sans SC');
    expect(fallbackFamily('設定', 'zh-Hant', 'Inter')).toBe('Noto Sans TC');
    expect(fallbackFamily('設定', 'ja', 'Inter')).toBe('Noto Sans JP');
    expect(fallbackFamily('설정', 'ko', 'Inter')).toBe('Noto Sans KR');
  });

  it('keeps a font that already names the script', () => {
    expect(fallbackFamily('مرحبا', 'ar', 'IBM Plex Sans Arabic')).toBeNull();
    expect(fallbackFamily('設定', 'ja', 'Noto Serif JP')).toBeNull();
    expect(fallbackFamily('สวัสดี', 'th', 'Noto Sans Thai')).toBeNull();
    // A Japanese font does not cover Korean.
    expect(fallbackFamily('설정', 'ko', 'Noto Sans JP')).toBe('Noto Sans KR');
  });

  it('keeps the font when the text needs no special script', () => {
    expect(fallbackFamily('Einstellungen', 'de', 'Inter')).toBeNull();
  });
});

describe('closestStyle', () => {
  const noto = ['Thin', 'Light', 'Regular', 'Medium', 'SemiBold', 'Bold', 'Black'];

  it('reads weights from style names', () => {
    expect(weightOf('Regular')).toBe(400);
    expect(weightOf('Semi Bold')).toBe(600);
    expect(weightOf('SemiBold Italic')).toBe(600);
    expect(weightOf('Extra Bold')).toBe(800);
    expect(weightOf('ExtraLight')).toBe(200);
    expect(weightOf('Book')).toBe(400);
  });

  it('keeps the weight when the family has it', () => {
    expect(closestStyle('Semi Bold', noto)).toBe('SemiBold');
    expect(closestStyle('Bold Italic', noto)).toBe('Bold');
  });

  it('takes the nearest weight otherwise', () => {
    expect(closestStyle('Extra Bold', ['Regular', 'Bold'])).toBe('Bold');
    expect(closestStyle('Medium', ['Regular', 'Bold'])).toBe('Regular');
    expect(closestStyle('Light', ['Regular'])).toBe('Regular');
  });

  it('prefers upright styles and returns null when there are none', () => {
    expect(closestStyle('Bold', ['Bold Italic', 'Regular'])).toBe('Regular');
    expect(closestStyle('Bold', [])).toBeNull();
  });
});
