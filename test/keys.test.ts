import { describe, expect, it } from 'vitest';
import { buildKeys, figmaFileName, keySegments, slugSegment } from '../src/shared/keys';

describe('slugSegment', () => {
  it('lowercases and joins words with underscores', () => {
    expect(slugSegment('Sign Up Button')).toBe('sign_up_button');
    expect(slugSegment('  CTA / Primary  ')).toBe('cta_primary');
  });
  it('drops accents but keeps letters of other scripts', () => {
    expect(slugSegment('Café Menü')).toBe('cafe_menu');
    expect(slugSegment('ようこそ')).toBe('ようこそ');
  });
  it('never returns an empty segment and has no dots', () => {
    expect(slugSegment('...')).toBe('text');
    expect(slugSegment('a.b')).toBe('a_b');
  });
  it('caps the length', () => {
    expect(slugSegment('x'.repeat(100)).length).toBe(48);
  });
});

describe('keySegments', () => {
  it('leaves out wrappers with default Figma names but keeps root and layer', () => {
    expect(keySegments(['Home', 'Frame 12', 'Group', 'Hero', 'Title'])).toEqual(['home', 'hero', 'title']);
    expect(keySegments(['Frame 1', 'Frame 2'])).toEqual(['frame_1', 'frame_2']);
  });
});

describe('buildKeys', () => {
  it('builds dotted keys from layer paths', () => {
    expect(buildKeys([['Home', 'Hero', 'Title']])).toEqual(['home.hero.title']);
  });

  it('numbers duplicates', () => {
    const keys = buildKeys([
      ['Card', 'Label'],
      ['Card', 'Label'],
      ['Card', 'Label'],
    ]);
    expect(keys).toEqual(['card.label', 'card.label_2', 'card.label_3']);
  });

  it('never makes one key the group of another', () => {
    const keys = buildKeys([
      ['Home', 'Title'],
      ['Home', 'Title', 'Sub'],
    ]);
    expect(keys).toEqual(['home.title_text', 'home.title.sub']);
    for (const a of keys) for (const b of keys) if (a !== b) expect(b.startsWith(`${a}.`)).toBe(false);
  });

  it('returns unique keys for many colliding layers', () => {
    const paths = Array.from({ length: 50 }, (_, i) => (i % 2 ? ['A', 'B'] : ['A', 'B', 'C']));
    const keys = buildKeys(paths);
    expect(new Set(keys).size).toBe(keys.length);
    for (const a of keys) for (const b of keys) if (a !== b) expect(b.startsWith(`${a}.`)).toBe(false);
  });
});

describe('figmaFileName', () => {
  it('prefixes figma/ and removes dots and slashes', () => {
    expect(figmaFileName('Checkout v2.1 / Mobile')).toBe('figma/Checkout v2-1 - Mobile');
    expect(figmaFileName('landing.fig')).toBe('figma/landing-fig');
  });
  it('falls back for empty names', () => {
    expect(figmaFileName('   ')).toBe('figma/untitled');
  });
});
