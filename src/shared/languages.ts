/** The 13 languages LocIn translates between, in the order the app lists them. */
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
  { code: 'zh', name: 'Chinese' },
  { code: 'ar', name: 'Arabic' },
  { code: 'ru', name: 'Russian' },
  { code: 'nl', name: 'Dutch' },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]['code'];
export type HorizontalAlign = 'LEFT' | 'CENTER' | 'RIGHT' | 'JUSTIFIED';

const CODES: readonly string[] = LANGUAGES.map((l) => l.code);
const RTL: ReadonlySet<string> = new Set(['ar']);

export function isSupported(code: string): code is LanguageCode {
  return CODES.includes(code);
}

/** "pt-BR", "zh_Hans", " EN " -> "pt", "zh", "en". Null when LocIn does not support it. */
export function normalizeLanguage(input: string): LanguageCode | null {
  const base = input.trim().toLowerCase().split(/[-_]/)[0] ?? '';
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
