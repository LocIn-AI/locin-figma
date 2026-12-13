import { describe, expect, it, vi } from 'vitest';
import { translateTexts } from '../src/ui/pipeline';
import type { BatchRequest, Job, LocinApiLike, UpsertItem } from '../src/ui/api';
import type { RemoteString } from '../src/shared/plan';

/** An in-memory LocIn: upsert stores, batch translate makes a job that finishes on the second poll. */
function fakeApi(initial: RemoteString[] = []) {
  let nextId = 100;
  const strings = new Map(initial.map((s) => [s.fullKey, structuredClone(s)]));
  const jobs = new Map<string, { polls: number; body: BatchRequest }>();
  const api: LocinApiLike & { batches: BatchRequest[]; upserts: UpsertItem[][] } = {
    batches: [],
    upserts: [],
    async listStrings() {
      return [...strings.values()].map((s) => structuredClone(s));
    },
    async upsertStrings(_p, _lang, items) {
      api.upserts.push(items);
      let created = 0;
      let updated = 0;
      for (const it of items) {
        const s = strings.get(it.key);
        if (s) {
          s.sourceText = it.text;
          updated++;
        } else {
          strings.set(it.key, { id: nextId++, fullKey: it.key, sourceText: it.text, translations: [] });
          created++;
        }
      }
      return { total: items.length, created, updated };
    },
    async batchTranslate(_p, body) {
      api.batches.push(body);
      const jobId = `job-${api.batches.length}`;
      jobs.set(jobId, { polls: 0, body });
      return { jobId };
    },
    async getJob(jobId): Promise<Job> {
      const job = jobs.get(jobId)!;
      job.polls++;
      if (job.polls < 2) return { id: jobId, status: 'processing', progress: { current: 0, total: 1 } };
      for (const s of strings.values()) {
        if (!job.body.stringIds.includes(s.id)) continue;
        for (const l of job.body.languages) {
          const has = s.translations.find((t) => t.language === l);
          if (has && job.body.skipTranslated) continue;
          s.translations = s.translations.filter((t) => t.language !== l);
          s.translations.push({ language: l, translatedText: `${s.sourceText} [${l}]` });
        }
      }
      return { id: jobId, status: 'completed', progress: { current: 1, total: 1 } };
    },
  };
  return api;
}

const input = (texts: { key: string; text: string }[], languages = ['de', 'fr']) => ({
  projectId: 7,
  fileName: 'figma/Checkout',
  sourceLanguage: 'en',
  languages,
  texts: texts.map((t) => ({ ...t, context: 'ctx' })),
});

const noSleep = async () => undefined;

describe('translateTexts', () => {
  it('upserts into the figma file, translates new strings and returns the table', async () => {
    const api = fakeApi();
    const progress = vi.fn();
    const r = await translateTexts(
      { api, sleep: noSleep, onProgress: progress },
      input([
        { key: 'checkout.title', text: 'Checkout' },
        { key: 'checkout.pay', text: 'Pay now' },
      ]),
    );
    expect(api.upserts[0][0]).toEqual({ key: 'checkout.title', text: 'Checkout', context: 'ctx', fileName: 'figma/Checkout' });
    expect(api.batches).toEqual([{ stringIds: [100, 101], languages: ['de', 'fr'] }]);
    expect(r.translations.de['checkout.pay']).toBe('Pay now [de]');
    expect(r.translations.fr['checkout.title']).toBe('Checkout [fr]');
    expect(r).toMatchObject({ created: 2, updated: 0, requested: 4, jobIds: ['job-1'], warnings: [] });
    expect(progress).toHaveBeenCalledWith('Translating… 0/1');
  });

  it('retranslates edited strings, fills missing languages only, and skips the rest', async () => {
    const api = fakeApi([
      { id: 1, fullKey: 'a', sourceText: 'Same', translations: [{ language: 'de', translatedText: 'Gleich' }, { language: 'fr', translatedText: 'Pareil' }] },
      { id: 2, fullKey: 'b', sourceText: 'Old', translations: [{ language: 'de', translatedText: 'Alt' }, { language: 'fr', translatedText: 'Vieux' }] },
      { id: 3, fullKey: 'c', sourceText: 'Half', translations: [{ language: 'de', translatedText: 'Halb' }] },
    ]);
    const r = await translateTexts(
      { api, sleep: noSleep },
      input([
        { key: 'a', text: 'Same' },
        { key: 'b', text: 'Edited' },
        { key: 'c', text: 'Half' },
      ]),
    );
    expect(api.batches).toEqual([
      { stringIds: [2], languages: ['de', 'fr'] },
      { stringIds: [3], languages: ['de', 'fr'], skipTranslated: true },
    ]);
    expect(r.translations.de).toEqual({ a: 'Gleich', b: 'Edited [de]', c: 'Halb' });
    expect(r.translations.fr.c).toBe('Half [fr]');
    expect(r).toMatchObject({ requested: 3, upToDate: 1 });
  });

  it('does not start a job when everything is translated', async () => {
    const api = fakeApi([{ id: 1, fullKey: 'a', sourceText: 'Hi', translations: [{ language: 'de', translatedText: 'Hallo' }] }]);
    const r = await translateTexts({ api, sleep: noSleep }, input([{ key: 'a', text: 'Hi' }], ['de']));
    expect(api.batches).toEqual([]);
    expect(r.translations.de.a).toBe('Hallo');
    expect(r.requested).toBe(0);
  });

  it('reports a failed job and still returns what exists', async () => {
    const api = fakeApi();
    api.getJob = async (id) => ({ id, status: 'failed', progress: { current: 1, total: 4 } });
    const r = await translateTexts({ api, sleep: noSleep }, input([{ key: 'a', text: 'Hi' }]));
    expect(r.warnings[0]).toContain('failed after 1/4');
    expect(r.translations).toEqual({ de: {}, fr: {} });
  });

  it('upserts in chunks of 500', async () => {
    const api = fakeApi();
    const texts = Array.from({ length: 1201 }, (_, i) => ({ key: `k${i}`, text: `t${i}` }));
    await translateTexts({ api, sleep: noSleep }, input(texts, ['de']));
    expect(api.upserts.map((u) => u.length)).toEqual([500, 500, 201]);
  });

  it('passes API errors through', async () => {
    const api = fakeApi();
    api.batchTranslate = async () => {
      throw new Error('Insufficient tokens');
    };
    await expect(translateTexts({ api, sleep: noSleep }, input([{ key: 'a', text: 'Hi' }]))).rejects.toThrow('Insufficient tokens');
  });
});
