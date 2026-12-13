/** Deciding what to send to LocIn's batch translate, and reading the results back. */

export interface RemoteTranslation {
  language: string;
  translatedText: string;
}

/** A string as GET /projects/:id/strings returns it (the fields used here). */
export interface RemoteString {
  id: number;
  fullKey: string;
  sourceText: string | null;
  translations: RemoteTranslation[];
}

export interface LocalString {
  key: string;
  text: string;
}

export interface TranslationPlan {
  /** New or edited in Figma: translate every target language, replacing old translations. */
  changedIds: number[];
  /** Unchanged, but missing some target language: translate only what is missing. */
  missingIds: number[];
  /** Unchanged and translated into every target language: nothing to do, nothing charged. */
  upToDate: number;
  /** Keys LocIn did not return after the upsert. */
  notFound: string[];
}

const has = (s: RemoteString, language: string) =>
  s.translations.some((t) => t.language === language && t.translatedText.trim() !== '');

/**
 * before: the file's strings before this run's upsert, by key. after: the same
 * file after it. A string counts as changed when its source text differs from
 * before (or it is new), because LocIn keeps old translations when the source
 * text is updated.
 */
export function planTranslation(
  before: ReadonlyMap<string, RemoteString>,
  after: readonly RemoteString[],
  local: readonly LocalString[],
  languages: readonly string[],
): TranslationPlan {
  const afterByKey = new Map(after.map((s) => [s.fullKey, s]));
  const plan: TranslationPlan = { changedIds: [], missingIds: [], upToDate: 0, notFound: [] };
  const done = new Set<number>();
  for (const s of local) {
    const remote = afterByKey.get(s.key);
    if (!remote) {
      plan.notFound.push(s.key);
      continue;
    }
    if (done.has(remote.id)) continue;
    done.add(remote.id);
    const prev = before.get(s.key);
    if (!prev || prev.sourceText !== s.text) plan.changedIds.push(remote.id);
    else if (languages.some((l) => !has(remote, l))) plan.missingIds.push(remote.id);
    else plan.upToDate += 1;
  }
  return plan;
}

/** Number of translations the plan asks LocIn for; each one costs one credit. */
export function plannedTranslationCount(
  plan: TranslationPlan,
  after: readonly RemoteString[],
  languages: readonly string[],
): number {
  const byId = new Map(after.map((s) => [s.id, s]));
  let n = plan.changedIds.length * languages.length;
  for (const id of plan.missingIds) {
    const s = byId.get(id);
    n += languages.filter((l) => !s || !has(s, l)).length;
  }
  return n;
}

export type TranslationTable = Record<string, Record<string, string>>;

/** { de: { "home.title": "Startseite" }, ... } for the requested languages. */
export function translationsByKey(
  strings: readonly RemoteString[],
  languages: readonly string[],
): TranslationTable {
  const table: TranslationTable = {};
  for (const l of languages) table[l] = {};
  for (const s of strings) {
    for (const t of s.translations) {
      if (table[t.language] && t.translatedText.trim() !== '') {
        table[t.language][s.fullKey] = t.translatedText;
      }
    }
  }
  return table;
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
