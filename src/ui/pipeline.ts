/**
 * Send collected texts to LocIn and get translations back:
 * read the file's strings, upsert ours, plan, batch translate, poll, read again.
 */
import type { LocinApiLike, Job } from './api';
import type { CollectedText } from '../shared/messages';
import {
  chunk,
  planTranslation,
  plannedTranslationCount,
  translationsByKey,
  type RemoteString,
  type TranslationTable,
} from '../shared/plan';

export interface PipelineInput {
  projectId: number;
  fileName: string;
  sourceLanguage: string;
  languages: string[];
  texts: CollectedText[];
}

export interface PipelineResult {
  translations: TranslationTable;
  created: number;
  updated: number;
  /** Translations requested from LocIn (credits charged, unless a job fails and refunds). */
  requested: number;
  upToDate: number;
  jobIds: string[];
  warnings: string[];
}

export interface PipelineDeps {
  api: LocinApiLike;
  onProgress?: (message: string) => void;
  sleep?: (ms: number) => Promise<void>;
  pollIntervalMs?: number;
  /** Give up waiting for a job after this long. */
  jobTimeoutMs?: number;
}

/** LocIn's bulk upsert takes up to 1000 strings per call. */
const UPSERT_CHUNK = 500;

export async function translateTexts(deps: PipelineDeps, input: PipelineInput): Promise<PipelineResult> {
  const { api } = deps;
  const say = deps.onProgress ?? (() => undefined);
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const pollMs = deps.pollIntervalMs ?? 1500;
  const timeoutMs = deps.jobTimeoutMs ?? 10 * 60_000;
  const { projectId, fileName, sourceLanguage, languages, texts } = input;
  const warnings: string[] = [];

  say(`Reading ${fileName} in LocIn…`);
  const before = new Map((await api.listStrings(projectId, fileName)).map((s) => [s.fullKey, s]));

  let created = 0;
  let updated = 0;
  const parts = chunk(texts, UPSERT_CHUNK);
  for (const [i, part] of parts.entries()) {
    say(parts.length > 1 ? `Saving strings (${i + 1}/${parts.length})…` : `Saving ${texts.length} strings…`);
    const r = await api.upsertStrings(
      projectId,
      sourceLanguage,
      part.map((t) => ({ key: t.key, text: t.text, context: t.context, fileName })),
    );
    created += r.created;
    updated += r.updated;
  }

  const after = await api.listStrings(projectId, fileName);
  const plan = planTranslation(before, after, texts, languages);
  if (plan.notFound.length) {
    warnings.push(`LocIn did not return ${plan.notFound.length} saved key(s): ${plan.notFound.slice(0, 5).join(', ')}`);
  }
  const requested = plannedTranslationCount(plan, after, languages);

  const batches = [
    { stringIds: plan.changedIds, languages },
    { stringIds: plan.missingIds, languages, skipTranslated: true },
  ].filter((b) => b.stringIds.length > 0);

  const jobIds: string[] = [];
  for (const body of batches) {
    const { jobId } = await api.batchTranslate(projectId, body);
    jobIds.push(jobId);
  }
  if (jobIds.length === 0) say('Everything is already translated.');

  for (const jobId of jobIds) {
    const job = await waitForJob(api, jobId, { sleep, pollMs, timeoutMs, say });
    if (job.status === 'failed') {
      warnings.push(
        `Translation job ${jobId} failed after ${job.progress.current}/${job.progress.total}. LocIn refunds what it did not translate; run it again to retry.`,
      );
    } else if (job.status !== 'completed') {
      warnings.push(`Translation job ${jobId} was still ${job.status} after ${Math.round(timeoutMs / 60000)} min; using what is done.`);
    }
  }

  const final: RemoteString[] = jobIds.length ? await api.listStrings(projectId, fileName) : after;
  return {
    translations: translationsByKey(final, languages),
    created,
    updated,
    requested,
    upToDate: plan.upToDate,
    jobIds,
    warnings,
  };
}

async function waitForJob(
  api: LocinApiLike,
  jobId: string,
  o: { sleep: (ms: number) => Promise<void>; pollMs: number; timeoutMs: number; say: (m: string) => void },
): Promise<Job> {
  const started = Date.now();
  for (;;) {
    const job = await api.getJob(jobId);
    if (job.status === 'completed' || job.status === 'failed') return job;
    const { current, total } = job.progress;
    o.say(`Translating… ${current}/${total}`);
    if (Date.now() - started > o.timeoutMs) return job;
    await o.sleep(o.pollMs);
  }
}
