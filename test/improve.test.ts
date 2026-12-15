import { describe, expect, it, vi } from 'vitest';
import { LocinApi, LocinApiError, classifyError, describeError } from '../src/ui/api';
import { improveTexts, type ImproveApi } from '../src/ui/improve';
import type { ImprovableText } from '../src/shared/messages';
import type { RemoteString } from '../src/shared/plan';

const LIMIT = 'Free plan includes 20 improvements a day. Upgrade for unlimited.';

const strings: RemoteString[] = [
  { id: 1, fullKey: 'home.title', sourceText: 'Home', translations: [{ language: 'de', translatedText: 'Startseite' }] },
  { id: 2, fullKey: 'home.cta', sourceText: 'Buy', translations: [{ language: 'de', translatedText: 'Kaufen' }] },
  { id: 3, fullKey: 'home.new', sourceText: 'New', translations: [] },
];
const item = (nodeId: string, key: string, language = 'de'): ImprovableText => ({ nodeId, key, language, text: 'x' });

function setup(improve: ImproveApi['improve']) {
  const api: ImproveApi = { listStrings: vi.fn(async () => strings), improve: vi.fn(improve) };
  return api;
}

describe('improveTexts', () => {
  it('improves stored translations and returns the new texts', async () => {
    const api = setup(async (b) => ({ ...b, previous: 'old', translation: `better ${b.stringId}`, status: 'improved' }));
    const r = await improveTexts(
      { api },
      { projectId: 7, fileName: 'figma/Doc', instruction: '  shorter ', items: [item('n1', 'home.title'), item('n2', 'home.cta')] },
    );
    expect(r.updates).toEqual([
      { nodeId: 'n1', text: 'better 1' },
      { nodeId: 'n2', text: 'better 2' },
    ]);
    expect(api.improve).toHaveBeenCalledWith({ projectId: 7, stringId: 1, language: 'de', instruction: 'shorter' });
    expect(r.stopped).toBeUndefined();
  });

  it('leaves the instruction out when it is empty', async () => {
    const api = setup(async (b) => ({ ...b, previous: 'a', translation: 'a', status: 'unchanged' }));
    const r = await improveTexts({ api }, { projectId: 7, fileName: 'f', instruction: ' ', items: [item('n1', 'home.title')] });
    expect(api.improve).toHaveBeenCalledWith({ projectId: 7, stringId: 1, language: 'de' });
    expect(r).toMatchObject({ updates: [], unchanged: 1 });
  });

  it('skips layers with no translation stored in LocIn without calling the API', async () => {
    const api = setup(async () => {
      throw new Error('not called');
    });
    const r = await improveTexts(
      { api },
      { projectId: 7, fileName: 'f', items: [item('n1', 'home.new'), item('n2', 'gone.key'), item('n3', 'home.title', 'fr')] },
    );
    expect(r.notStored).toBe(3);
    expect(api.improve).not.toHaveBeenCalled();
  });

  it('stops at the daily limit and keeps what was improved before it', async () => {
    let n = 0;
    const api = setup(async (b) => {
      if (++n === 2) throw new LocinApiError(classifyError(403, LIMIT), 403, LIMIT);
      return { ...b, previous: 'old', translation: 'new', status: 'improved' };
    });
    const r = await improveTexts(
      { api },
      { projectId: 7, fileName: 'f', items: [item('n1', 'home.title'), item('n2', 'home.cta'), item('n3', 'home.title')] },
    );
    expect(r.updates).toEqual([{ nodeId: 'n1', text: 'new' }]);
    expect(api.improve).toHaveBeenCalledTimes(2);
    expect(describeError(r.stopped)).toEqual({
      title: 'Plan limit reached',
      detail: `${LIMIT} Upgrade your plan in LocIn under Settings → Billing.`,
    });
  });

  it('goes on after a rejected text', async () => {
    let n = 0;
    const api = setup(async (b) => {
      if (++n === 1) throw new LocinApiError('other', 422, 'The improved text was not saved: placeholder {name} is missing');
      return { ...b, previous: 'old', translation: 'new', status: 'improved' };
    });
    const r = await improveTexts({ api }, { projectId: 7, fileName: 'f', items: [item('n1', 'home.title'), item('n2', 'home.cta')] });
    expect(r.rejected).toEqual(['home.title (de): The improved text was not saved: placeholder {name} is missing']);
    expect(r.updates).toEqual([{ nodeId: 'n2', text: 'new' }]);
  });
});

describe('LocinApi.improve', () => {
  it('posts to /translate/improve and reports the daily limit as a plan limit', async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ message: LIMIT, statusCode: 403 }), { status: 403 }),
    );
    const api = new LocinApi('https://api.locin.dev', 'lk_x', fetchMock as unknown as typeof fetch);
    const err = await api.improve({ projectId: 1, stringId: 2, language: 'de', instruction: 'shorter' }).catch((e) => e);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.locin.dev/api/v1/translate/improve');
    expect(JSON.parse(init.body as string)).toEqual({ projectId: 1, stringId: 2, language: 'de', instruction: 'shorter' });
    expect(err.kind).toBe('limit');
    expect(err.serverMessage).toBe(LIMIT);
  });
});
