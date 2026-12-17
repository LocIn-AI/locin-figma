/** A small client for the LocIn public API, run from the plugin's UI iframe. */
import type { RemoteString } from '../shared/plan';

export const API_PREFIX = '/api/v1';

export type ErrorKind = 'auth' | 'credits' | 'limit' | 'permission' | 'rate' | 'network' | 'other';

export class LocinApiError extends Error {
  constructor(
    readonly kind: ErrorKind,
    readonly status: number,
    /** The API's own message, shown to the user as is. */
    readonly serverMessage: string,
  ) {
    super(serverMessage);
    this.name = 'LocinApiError';
  }
}

/** 403 carries plan limits and missing credits as well as missing scopes; the message tells them apart. */
export function classifyError(status: number, message: string): ErrorKind {
  if (status === 401) return 'auth';
  if (status === 429) return 'rate';
  if (status === 402 || (status === 403 && /insufficient (tokens|credits)/i.test(message))) return 'credits';
  // "… limit reached" for plan totals; "Free plan includes 20 improvements a day" for the daily improve cap.
  if (status === 403 && /limit reached|free plan includes/i.test(message)) return 'limit';
  if (status === 403) return 'permission';
  return 'other';
}

/** A title and the API's message, for the error banner. */
export function describeError(err: unknown): { title: string; detail: string } {
  if (err instanceof LocinApiError) {
    const titles: Record<ErrorKind, string> = {
      auth: 'LocIn did not accept the API key',
      credits: 'Not enough LocIn credits',
      limit: 'Plan limit reached',
      permission: 'Not allowed',
      rate: 'Too many requests',
      network: 'Could not reach LocIn',
      other: `LocIn answered ${err.status}`,
    };
    const hints: Partial<Record<ErrorKind, string>> = {
      auth: ' Create a new key in LocIn under Settings → Developer.',
      credits: ' Buy credits or upgrade in LocIn under Settings → Billing, then run it again.',
      limit: ' Upgrade your plan in LocIn under Settings → Billing.',
      permission:
        ' The key needs the scopes projects:read, projects:write, translate and jobs:read, and edit access to the project.',
      rate: ' Wait a minute and try again.',
    };
    return { title: titles[err.kind], detail: err.serverMessage + (hints[err.kind] ?? '') };
  }
  return { title: 'Something went wrong', detail: err instanceof Error ? err.message : String(err) };
}

async function readMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  if (!text) return res.statusText || `HTTP ${res.status}`;
  try {
    const parsed = JSON.parse(text) as { message?: unknown; error?: unknown };
    if (Array.isArray(parsed.message)) return parsed.message.map(String).join('; ');
    if (typeof parsed.message === 'string' && parsed.message) return parsed.message;
    if (typeof parsed.error === 'string') return parsed.error;
  } catch {
    // not JSON
  }
  return text.slice(0, 300);
}

export interface Project {
  id: number;
  name: string;
  canEdit: boolean;
}

export interface Job {
  id: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  progress: { current: number; total: number };
}

export interface UpsertItem {
  key: string;
  text: string;
  context?: string;
  fileName: string;
}

export interface BatchRequest {
  stringIds: number[];
  languages: string[];
  skipTranslated?: boolean;
}

export interface ImproveRequest {
  projectId: number;
  stringId: number;
  language: string;
  /** Free text, e.g. "shorter", "more formal"; at most 500 characters. */
  instruction?: string;
}

export interface ImproveOutcome {
  stringId: number;
  language: string;
  previous: string;
  translation: string;
  status: 'improved' | 'unchanged' | 'rejected';
}

/** The calls the translation pipeline needs; LocinApi implements them over HTTP. */
export interface LocinApiLike {
  listStrings(projectId: number, fileName: string): Promise<RemoteString[]>;
  upsertStrings(
    projectId: number,
    sourceLanguage: string,
    strings: UpsertItem[],
  ): Promise<{ total: number; created: number; updated: number }>;
  batchTranslate(projectId: number, body: BatchRequest): Promise<{ jobId: string }>;
  getJob(jobId: string): Promise<Job>;
}

export class LocinApi implements LocinApiLike {
  private readonly base: string;

  constructor(
    apiBase: string,
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch = (...args) => fetch(...args),
    private readonly sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  ) {
    this.base = apiBase.replace(/\/+$/, '') + API_PREFIX;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    // The throttler's Retry-After headers are not exposed to browsers, so back off on a fixed schedule.
    const waits = [1500, 4000, 10000];
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await this.fetchImpl(this.base + path, {
          method,
          credentials: 'omit',
          redirect: 'error',
          headers: {
            'X-API-Key': this.apiKey,
            Accept: 'application/json',
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch {
        throw new LocinApiError(
          'network',
          0,
          'Could not reach api.locin.dev. Check your connection or ask your network administrator about CORS restrictions.',
        );
      }
      if (res.status === 429 && attempt < waits.length) {
        await this.sleep(waits[attempt]);
        continue;
      }
      if (!res.ok) {
        const message = await readMessage(res);
        throw new LocinApiError(classifyError(res.status, message), res.status, message);
      }
      const text = await res.text();
      return (text ? JSON.parse(text) : null) as T;
    }
  }

  async listProjects(): Promise<Project[]> {
    const rows = await this.request<Array<{ id: number; name: string; canEdit?: boolean }>>('GET', '/projects');
    return rows.map((p) => ({ id: p.id, name: p.name, canEdit: p.canEdit !== false }));
  }

  async listStrings(projectId: number, fileName: string): Promise<RemoteString[]> {
    const out: RemoteString[] = [];
    const limit = 500;
    for (let page = 1; ; page++) {
      const q = new URLSearchParams({ fileName, page: String(page), limit: String(limit) });
      const res = await this.request<{ data: RemoteString[]; meta: { totalPages: number } }>(
        'GET',
        `/projects/${projectId}/strings?${q}`,
      );
      out.push(...res.data);
      if (page >= res.meta.totalPages || res.data.length === 0) return out;
    }
  }

  upsertStrings(projectId: number, sourceLanguage: string, strings: UpsertItem[]) {
    return this.request<{ total: number; created: number; updated: number }>(
      'POST',
      `/projects/${projectId}/strings/bulk`,
      { sourceLanguage, strings },
    );
  }

  batchTranslate(projectId: number, body: BatchRequest) {
    return this.request<{ jobId: string }>('POST', `/projects/${projectId}/translate/batch`, body);
  }

  getJob(jobId: string) {
    return this.request<Job>('GET', `/jobs/${encodeURIComponent(jobId)}`);
  }

  /** Rewrites one stored translation. 403 when a free plan is over its daily improve limit. */
  improve(body: ImproveRequest) {
    return this.request<ImproveOutcome>('POST', '/translate/improve', body);
  }
}
