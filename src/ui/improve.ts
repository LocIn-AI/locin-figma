/** Improve translations that are already stored in LocIn, one POST /translate/improve per layer. */
import { LocinApiError, type ImproveOutcome, type ImproveRequest } from './api';
import type { ImprovableText, ImprovedText } from '../shared/messages';
import type { RemoteString } from '../shared/plan';

export interface ImproveApi {
  listStrings(projectId: number, fileName: string): Promise<RemoteString[]>;
  improve(body: ImproveRequest): Promise<ImproveOutcome>;
}

export interface ImproveResult {
  /** New texts to put into the layers. */
  updates: ImprovedText[];
  /** LocIn kept the translation as it was. */
  unchanged: number;
  /** Layers whose string or translation is not in this LocIn file. */
  notStored: number;
  /** "key (language): why LocIn did not save the new text". */
  rejected: string[];
  /** Set when the run stopped early (daily limit, credits, key, network); what was done before it is kept. */
  stopped?: unknown;
}

export const INSTRUCTION_MAX = 500;

export async function improveTexts(
  deps: { api: ImproveApi; onProgress?: (message: string) => void },
  input: { projectId: number; fileName: string; instruction?: string; items: ImprovableText[] },
): Promise<ImproveResult> {
  const say = deps.onProgress ?? (() => undefined);
  const instruction = input.instruction?.trim().slice(0, INSTRUCTION_MAX) || undefined;
  const result: ImproveResult = { updates: [], unchanged: 0, notStored: 0, rejected: [] };

  say(`Reading ${input.fileName} in LocIn…`);
  const byKey = new Map((await deps.api.listStrings(input.projectId, input.fileName)).map((s) => [s.fullKey, s]));

  // ponytail: one request at a time (about 2 s each); use POST /translate/improve/batch if selections get large.
  for (const [i, item] of input.items.entries()) {
    const stored = byKey.get(item.key);
    if (!stored?.translations.some((t) => t.language === item.language && t.translatedText.trim() !== '')) {
      result.notStored += 1;
      continue;
    }
    say(`Improving… ${i + 1}/${input.items.length}`);
    try {
      const outcome = await deps.api.improve({
        projectId: input.projectId,
        stringId: stored.id,
        language: item.language,
        ...(instruction ? { instruction } : {}),
      });
      if (outcome.status === 'improved') result.updates.push({ nodeId: item.nodeId, text: outcome.translation });
      else result.unchanged += 1;
    } catch (err) {
      if (err instanceof LocinApiError && err.status === 422) {
        result.rejected.push(`${item.key} (${item.language}): ${err.serverMessage}`);
      } else if (err instanceof LocinApiError && err.status === 404) {
        result.notStored += 1;
      } else {
        result.stopped = err;
        break;
      }
    }
  }
  return result;
}
