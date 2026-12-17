import { describe, expect, it, vi } from 'vitest';
import { LocinApi, LocinApiError, classifyError, describeError } from '../src/ui/api';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('LocinApi', () => {
  it('sends the key as X-API-Key to /api/v1', async () => {
    const fetchMock = vi.fn(async () => json(200, [{ id: 1, name: 'App', canEdit: true }]));
    const api = new LocinApi('https://api.locin.dev/', 'lk_test', fetchMock as unknown as typeof fetch);
    expect(await api.listProjects()).toEqual([{ id: 1, name: 'App', canEdit: true }]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.locin.dev/api/v1/projects');
    expect((init.headers as Record<string, string>)['X-API-Key']).toBe('lk_test');
    expect(init.credentials).toBe('omit');
    expect(init.redirect).toBe('error');
  });

  it('pages through strings of a file', async () => {
    const pages = [
      json(200, { data: [{ id: 1, fullKey: 'a', sourceText: 'A', translations: [] }], meta: { totalPages: 2 } }),
      json(200, { data: [{ id: 2, fullKey: 'b', sourceText: 'B', translations: [] }], meta: { totalPages: 2 } }),
    ];
    const fetchMock = vi.fn(async () => pages.shift()!);
    const api = new LocinApi('https://api.locin.dev', 'lk_x', fetchMock as unknown as typeof fetch);
    const strings = await api.listStrings(3, 'figma/My file');
    expect(strings.map((s) => s.id)).toEqual([1, 2]);
    expect((fetchMock.mock.calls[1] as unknown as [string])[0]).toBe(
      'https://api.locin.dev/api/v1/projects/3/strings?fileName=figma%2FMy+file&page=2&limit=500',
    );
  });

  it('turns a 403 about credits into a credits error with the server message', async () => {
    const msg = 'Insufficient tokens. You need 40 tokens but have 3. Purchase more tokens to continue.';
    const api = new LocinApi('https://api.locin.dev', 'lk_x', (async () => json(403, { message: msg, statusCode: 403 })) as typeof fetch);
    const err = await api.batchTranslate(1, { stringIds: [1], languages: ['de'] }).catch((e) => e);
    expect(err).toBeInstanceOf(LocinApiError);
    expect(err.kind).toBe('credits');
    expect(describeError(err).detail).toContain('You need 40 tokens but have 3');
  });

  it('joins validation messages', async () => {
    const api = new LocinApi('https://api.locin.dev', 'lk_x', (async () =>
      json(400, { message: ['strings must not be empty', 'sourceLanguage must be one of'] })) as typeof fetch);
    await expect(api.upsertStrings(1, 'en', [])).rejects.toThrow('strings must not be empty; sourceLanguage must be one of');
  });

  it('retries a 429 and then succeeds', async () => {
    const responses = [json(429, { message: 'ThrottlerException' }), json(200, { jobId: 'j1' })];
    const sleep = vi.fn(async () => undefined);
    const api = new LocinApi('https://api.locin.dev', 'lk_x', (async () => responses.shift()!) as typeof fetch, sleep);
    expect(await api.batchTranslate(1, { stringIds: [1], languages: ['de'] })).toEqual({ jobId: 'j1' });
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it('reports a network failure, mentioning CORS', async () => {
    const api = new LocinApi('https://api.locin.dev', 'lk_x', (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch);
    const err = await api.listProjects().catch((e) => e);
    expect(err.kind).toBe('network');
    expect(err.message).toContain('CORS');
  });
});

describe('classifyError', () => {
  it('tells plan limits, credits, auth and scopes apart', () => {
    expect(classifyError(401, 'Invalid or expired API key')).toBe('auth');
    expect(classifyError(403, 'Translation limit reached (500). Upgrade your plan')).toBe('limit');
    expect(classifyError(403, 'Target language limit reached (10).')).toBe('limit');
    expect(classifyError(403, 'Insufficient tokens. You need 4')).toBe('credits');
    expect(classifyError(403, 'Missing scope: translate')).toBe('permission');
    expect(classifyError(429, 'ThrottlerException')).toBe('rate');
    expect(classifyError(400, 'No strings to translate')).toBe('other');
  });
});
