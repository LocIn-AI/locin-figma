/** The 30 languages LocIn translates between, in the order the app lists them. */
export const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'tr', name: 'Turkish' },
  { code: 'es', name: 'Spanish' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'it', name: 'Italian' },
  { code: 'pt', name: 'Portuguese' },
  { code: 'ja', name: 'Japanese' },
  { code: 'ko', name: 'Korean' },
  { code: 'zh', name: 'Chinese (Simplified)' },
  { code: 'zh-Hant', name: 'Chinese (Traditional)' },
  { code: 'ar', name: 'Arabic' },
  { code: 'ru', name: 'Russian' },
  { code: 'nl', name: 'Dutch' },
  { code: 'pl', name: 'Polish' },
  { code: 'sv', name: 'Swedish' },
  { code: 'da', name: 'Danish' },
  { code: 'nb', name: 'Norwegian' },
  { code: 'fi', name: 'Finnish' },
  { code: 'cs', name: 'Czech' },
  { code: 'uk', name: 'Ukrainian' },
  { code: 'el', name: 'Greek' },
  { code: 'ro', name: 'Romanian' },
  { code: 'hu', name: 'Hungarian' },
  { code: 'he', name: 'Hebrew' },
  { code: 'hi', name: 'Hindi' },
  { code: 'id', name: 'Indonesian' },
  { code: 'th', name: 'Thai' },
  { code: 'vi', name: 'Vietnamese' },
  { code: 'ms', name: 'Malay' },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]['code'];
export type HorizontalAlign = 'LEFT' | 'CENTER' | 'RIGHT' | 'JUSTIFIED';

const CODES: readonly string[] = LANGUAGES.map((l) => l.code);
const RTL: ReadonlySet<string> = new Set(['ar', 'he']);

export function isSupported(code: string): code is LanguageCode {
  return CODES.includes(code);
}

/** "pt-BR", "zh_Hans", " EN " -> "pt", "zh", "en"; "zh-Hant" / "zh-TW" stay Traditional. Null when LocIn does not support it. */
export function normalizeLanguage(input: string): LanguageCode | null {
  const v = input.trim().replace('_', '-').toLowerCase();
  const exact = CODES.find((c) => c.toLowerCase() === v);
  if (exact) return exact as LanguageCode;
  if (/^zh-(hant|tw|hk|mo)\b/.test(v)) return 'zh-Hant';
  if (v === 'no' || v.startsWith('no-') || v.startsWith('nn')) return 'nb';
  const base = v.split('-')[0] ?? '';
  return isSupported(base) ? base : null;
}

export function languageName(code: string): string {
  return LANGUAGES.find((l) => l.code === code)?.name ?? code;
}

export function isRtl(code: string): boolean {
  return RTL.has(code);
}

/** Supported, unique, without the source language, in LocIn's order. */
export function targetLanguages(selected: readonly string[], source: string): LanguageCode[] {
  const wanted = new Set(
    selected.map(normalizeLanguage).filter((c): c is LanguageCode => c !== null),
  );
  const src = normalizeLanguage(source);
  return LANGUAGES.map((l) => l.code).filter((c) => wanted.has(c) && c !== src);
}

/** Left-aligned text becomes right-aligned in right-to-left languages; everything else is kept. */
export function alignmentFor(language: string, original: HorizontalAlign): HorizontalAlign {
  return isRtl(language) && original === 'LEFT' ? 'RIGHT' : original;
}
