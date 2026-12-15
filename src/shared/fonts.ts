/**
 * Font fallback for scripts a design's font usually cannot draw. Figma has no
 * API that says whether a font has a glyph, so the rule is by script: when the
 * translated text contains characters of one of these scripts and the layer's
 * font family does not name that script itself, the layer moves to the Noto
 * family that covers it.
 */

export type Script = 'thai' | 'devanagari' | 'hebrew' | 'arabic' | 'sc' | 'tc' | 'jp' | 'kr';

export const NOTO: Record<Script, string> = {
  thai: 'Noto Sans Thai',
  devanagari: 'Noto Sans Devanagari',
  hebrew: 'Noto Sans Hebrew',
  arabic: 'Noto Sans Arabic',
  sc: 'Noto Sans SC',
  tc: 'Noto Sans TC',
  jp: 'Noto Sans JP',
  kr: 'Noto Sans KR',
};

/** Family names that already cover the script, e.g. "IBM Plex Sans Arabic", "Noto Serif JP". */
const COVERS: Record<Script, RegExp> = {
  thai: /thai/i,
  devanagari: /devanagari|hindi/i,
  hebrew: /hebrew/i,
  arabic: /arabic|naskh|kufi/i,
  sc: /\b(sc|cjk|hans)\b|pingfang|yahei|simsun|simhei/i,
  tc: /\b(tc|hk|cjk|hant)\b|pingfang|jhenghei|mingliu/i,
  jp: /\b(jp|cjk|japanese)\b|hiragino|meiryo|yu gothic|mincho/i,
  kr: /\b(kr|cjk|korean)\b|malgun|apple sd gothic/i,
};

const THAI = /[฀-๿]/;
const DEVANAGARI = /[ऀ-ॿ]/;
const HEBREW = /[֐-׿יִ-ﭏ]/;
const ARABIC = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;
const KANA = /[぀-ヿ]/;
const HAN = /[㐀-䶿一-鿿豈-﫿]/;

/**
 * The script the text needs a special font for, or null (Latin, Cyrillic, Greek
 * and the like). Han characters look the same in code, so the target language
 * picks between Simplified, Traditional, Japanese and Korean.
 */
export function scriptOf(text: string, language: string): Script | null {
  if (THAI.test(text)) return 'thai';
  if (DEVANAGARI.test(text)) return 'devanagari';
  if (HEBREW.test(text)) return 'hebrew';
  if (ARABIC.test(text)) return 'arabic';
  if (HANGUL.test(text)) return 'kr';
  if (KANA.test(text)) return 'jp';
  if (HAN.test(text)) {
    const l = language.toLowerCase();
    if (l === 'ja') return 'jp';
    if (l === 'ko') return 'kr';
    return /^zh-(hant|tw|hk|mo)/.test(l) ? 'tc' : 'sc';
  }
  return null;
}

/** The Noto family to switch to, or null when the text needs none or the font already covers the script. */
export function fallbackFamily(text: string, language: string, family: string): string | null {
  const script = scriptOf(text, language);
  if (!script || COVERS[script].test(family)) return null;
  return NOTO[script];
}

const WEIGHTS: Array<[RegExp, number]> = [
  [/thin|hairline/, 100],
  [/extra ?light|ultra ?light/, 200],
  [/demi ?light/, 350],
  [/light/, 300],
  [/medium/, 500],
  [/semi ?bold|demi ?bold|demi/, 600],
  [/extra ?bold|ultra ?bold/, 800],
  [/bold/, 700],
  [/black|heavy/, 900],
];

/** "SemiBold Italic" -> 600; unknown names count as Regular. */
export function weightOf(style: string): number {
  const s = style.toLowerCase().replace(/[-_]/g, ' ');
  return WEIGHTS.find(([re]) => re.test(s))?.[1] ?? 400;
}

/**
 * The available style closest in weight to the wanted one. Upright styles win
 * over italic ones (these Noto families have no italics); on a tie the lighter
 * style is taken. Null when nothing is available.
 */
export function closestStyle(wanted: string, available: readonly string[]): string | null {
  if (available.length === 0) return null;
  const target = weightOf(wanted);
  const italic = (s: string) => (/italic|oblique/i.test(s) ? 1 : 0);
  return [...available].sort(
    (a, b) =>
      italic(a) - italic(b) ||
      Math.abs(weightOf(a) - target) - Math.abs(weightOf(b) - target) ||
      weightOf(a) - weightOf(b),
  )[0];
}
