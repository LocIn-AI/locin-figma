import { describe, expect, it } from 'vitest';
import {
  chunk,
  planTranslation,
  plannedTranslationCount,
  translationsByKey,
  type RemoteString,
} from '../src/shared/plan';

const remote = (id: number, fullKey: string, sourceText: string, langs: Record<string, string> = {}): RemoteString => ({
  id,
  fullKey,
  sourceText,
  translations: Object.entries(langs).map(([language, translatedText]) => ({ language, translatedText })),
});

describe('planTranslation', () => {
  const before = new Map([
    ['home.title', remote(1, 'home.title', 'Welcome', { de: 'Willkommen', fr: 'Bienvenue' })],
    ['home.cta', remote(2, 'home.cta', 'Start', { de: 'Los' })],
    ['home.old', remote(3, 'home.old', 'Old text', { de: 'Alt', fr: 'Vieux' })],
  ]);
  const after = [
    remote(1, 'home.title', 'Welcome', { de: 'Willkommen', fr: 'Bienvenue' }),
    remote(2, 'home.cta', 'Start', { de: 'Los' }),
    remote(3, 'home.old', 'New text', { de: 'Alt', fr: 'Vieux' }),
    remote(4, 'home.new', 'Fresh'),
  ];
  const local = [
    { key: 'home.title', text: 'Welcome' },
    { key: 'home.cta', text: 'Start' },
    { key: 'home.old', text: 'New text' },
    { key: 'home.new', text: 'Fresh' },
    { key: 'home.ghost', text: 'Lost' },
  ];

  it('splits strings into changed, missing a language, and up to date', () => {
    const plan = planTranslation(before, after, local, ['de', 'fr']);
    expect(plan.changedIds).toEqual([3, 4]);
    expect(plan.missingIds).toEqual([2]);
    expect(plan.upToDate).toBe(1);
    expect(plan.notFound).toEqual(['home.ghost']);
  });

  it('counts an empty translation as missing', () => {
    const b = new Map([['k', remote(1, 'k', 'Hi', { de: ' ' })]]);
    const plan = planTranslation(b, [remote(1, 'k', 'Hi', { de: ' ' })], [{ key: 'k', text: 'Hi' }], ['de']);
    expect(plan.missingIds).toEqual([1]);
  });

  it('counts the translations it will request', () => {
    const plan = planTranslation(before, after, local, ['de', 'fr']);
    // changed: 2 strings x 2 languages; missing: home.cta lacks fr only.
    expect(plannedTranslationCount(plan, after, ['de', 'fr'])).toBe(5);
  });
});

describe('translationsByKey', () => {
  it('builds a per-language table for the requested languages only', () => {
    const table = translationsByKey(
      [remote(1, 'a', 'A', { de: 'A-de', ja: 'A-ja' }), remote(2, 'b', 'B', { de: '' })],
      ['de', 'fr'],
    );
    expect(table).toEqual({ de: { a: 'A-de' }, fr: {} });
  });
});

describe('chunk', () => {
  it('splits into pieces', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 2)).toEqual([]);
  });
});
