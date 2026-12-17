/**
 * Main thread: reads the selection, measures text, duplicates frames per
 * language and fits the translations. Network calls happen in the UI iframe.
 */
import { collectTextNodes, nodeAtPath, type TextRef } from './shared/collect';
import { fitText, lineCount, type AutoResize, type Box } from './shared/fit';
import { closestStyle, fallbackFamily } from './shared/fonts';
import { buildKeys } from './shared/keys';
import { alignmentFor } from './shared/languages';
import {
  DEFAULT_API_BASE,
  type CollectedText,
  type ImprovableText,
  type ImprovedText,
  type LanguageResult,
  type NodeResult,
  type SelectionSummary,
  type Settings,
  type ToMain,
  type ToUi,
} from './shared/messages';
import type { TranslationTable } from './shared/plan';

const SETTINGS_KEY = 'locin:settings';
const GAP = 80;
const RED: SolidPaint = { type: 'SOLID', color: { r: 0.89, g: 0.26, b: 0.24 } };

const DEFAULT_SETTINGS: Settings = {
  apiKey: '',
  projectId: null,
  sourceLanguage: 'en',
  languages: ['de', 'fr', 'es'],
};

/** What the main thread remembers about one text layer between collect and apply. */
interface Collected {
  key: string;
  root: SceneNode;
  indexPath: number[];
  mode: AutoResize;
  box: Box;
  fontSize: number;
  fontName: FontName;
  /** Several fonts or sizes in one layer; the copy gets the first one throughout. */
  mixed: boolean;
  align: TextNode['textAlignHorizontal'];
}

let collected: Collected[] = [];

const post = (msg: ToUi) => figma.ui.postMessage(msg);

figma.showUI(__html__, { width: 380, height: 640, themeColors: false, title: 'LocIn' });

figma.on('selectionchange', () => post({ type: 'selection', selection: summarize() }));

figma.ui.onmessage = async (msg: ToMain) => {
  try {
    switch (msg.type) {
      case 'ready': {
        const saved = (await figma.clientStorage.getAsync(SETTINGS_KEY)) as (Partial<Settings> & { apiBase?: string }) | undefined;
        // Never send a key saved for a development server to production.
        const { apiBase, ...settings } = saved ?? {};
        post({
          type: 'init',
          settings: apiBase && apiBase !== DEFAULT_API_BASE ? DEFAULT_SETTINGS : { ...DEFAULT_SETTINGS, ...settings },
          documentName: figma.root.name,
          selection: summarize(),
        });
        break;
      }
      case 'save-settings':
        await figma.clientStorage.setAsync(SETTINGS_KEY, msg.settings);
        break;
      case 'collect':
        await collect();
        break;
      case 'apply':
        await apply(msg.languages, msg.translations);
        break;
      case 'collect-improve':
        collectImprovable();
        break;
      case 'apply-improved':
        await applyImproved(msg.items);
        break;
      case 'select-node': {
        const node = await figma.getNodeByIdAsync(msg.nodeId);
        if (node && node.type !== 'DOCUMENT' && node.type !== 'PAGE') {
          let page: BaseNode | null = node;
          while (page && page.type !== 'PAGE') page = page.parent;
          if (page && page.type === 'PAGE' && page !== figma.currentPage) await figma.setCurrentPageAsync(page);
          figma.currentPage.selection = [node as SceneNode];
          figma.viewport.scrollAndZoomIntoView([node as SceneNode]);
        } else {
          figma.notify('That layer no longer exists.');
        }
        break;
      }
    }
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};

function selectedRoots(): SceneNode[] {
  return figma.currentPage.selection.filter((n) => n.type === 'TEXT' || 'children' in n);
}

function summarize(): SelectionSummary {
  const roots = selectedRoots();
  let texts = 0;
  for (const r of roots) {
    if (r.type === 'TEXT') texts += 1;
    else if ('findAllWithCriteria' in r) texts += r.findAllWithCriteria({ types: ['TEXT'] }).length;
  }
  return { roots: roots.length, texts };
}

async function loadFonts(node: TextNode): Promise<void> {
  const fonts = node.getRangeAllFontNames(0, node.characters.length);
  await Promise.all(fonts.map((f) => figma.loadFontAsync(f)));
}

/** Families and their styles in this Figma; read again on every run, fonts can be installed in between. */
let fontIndex: Map<string, string[]> | null = null;

async function stylesOf(family: string): Promise<string[]> {
  if (!fontIndex) {
    fontIndex = new Map();
    for (const f of await figma.listAvailableFontsAsync()) {
      const styles = fontIndex.get(f.fontName.family);
      if (styles) styles.push(f.fontName.style);
      else fontIndex.set(f.fontName.family, [f.fontName.style]);
    }
  }
  return fontIndex.get(family) ?? [];
}

/**
 * Moves the whole layer to the Noto family for the text's script when its font
 * does not cover it, at the closest weight. Reports the family it switched to,
 * or the one it needed and did not find (the font is kept then).
 */
async function useFallbackFont(
  node: TextNode,
  text: string,
  language: string,
  current: FontName,
): Promise<{ switched?: string; missing?: string }> {
  const family = fallbackFamily(text, language, current.family);
  if (!family) return {};
  const style = closestStyle(current.style, await stylesOf(family));
  if (!style) return { missing: family };
  const font: FontName = { family, style };
  await figma.loadFontAsync(font);
  node.fontName = font;
  return { switched: family };
}

const firstFontName = (n: TextNode): FontName =>
  n.fontName === figma.mixed ? (n.getRangeFontName(0, 1) as FontName) : n.fontName;
const firstFontSize = (n: TextNode): number =>
  n.fontSize === figma.mixed ? (n.getRangeFontSize(0, 1) as number) : n.fontSize;

/** Height of one line at the node's current size: from lineHeight, or measured for AUTO. */
function lineHeightPx(node: TextNode): number {
  const size = firstFontSize(node);
  const lh = node.lineHeight === figma.mixed ? (node.getRangeLineHeight(0, 1) as LineHeight) : node.lineHeight;
  if (lh.unit === 'PIXELS') return lh.value;
  if (lh.unit === 'PERCENT') return (lh.value / 100) * size;
  const probe = node.clone();
  try {
    probe.textAutoResize = 'WIDTH_AND_HEIGHT';
    probe.characters = 'Hg';
    return probe.height;
  } finally {
    probe.remove();
  }
}

/**
 * Natural size of the node's text at fontSize, measured on a throwaway clone so
 * the document is not touched. Fixed boxes are measured with auto height at
 * their width, so overflowing text shows up as extra height.
 */
function measure(node: TextNode, mode: AutoResize, fontSize?: number): Box {
  const probe = node.clone();
  try {
    if (fontSize !== undefined) probe.fontSize = fontSize;
    // Truncation would cap the height at maxLines and hide the overflow being measured.
    if (probe.textTruncation !== 'DISABLED') probe.textTruncation = 'DISABLED';
    if (mode !== 'WIDTH_AND_HEIGHT') probe.textAutoResize = 'HEIGHT';
    return { width: probe.width, height: probe.height, lines: lineCount(probe.height, lineHeightPx(probe)) };
  } finally {
    probe.remove();
  }
}

async function collect(): Promise<void> {
  const roots = selectedRoots();
  if (roots.length === 0) {
    post({ type: 'error', message: 'Select one or more frames first.' });
    return;
  }
  const refs = collectTextNodes(roots as unknown as SceneNode[]) as unknown as TextRef<SceneNode>[];
  const warnings: string[] = [];
  const keys = buildKeys(refs.map((r) => r.namePath));
  const items: Collected[] = [];
  const texts: CollectedText[] = [];

  for (const [i, ref] of refs.entries()) {
    const node = ref.node as TextNode;
    if (node.hasMissingFont) {
      warnings.push(`"${node.name}" uses a font that is not available here; skipped.`);
      continue;
    }
    post({ type: 'progress', message: `Reading text layers… ${i + 1}/${refs.length}` });
    await loadFonts(node);
    const mixed = node.fontName === figma.mixed || node.fontSize === figma.mixed;
    if (mixed) warnings.push(`"${node.name}" mixes fonts or sizes; the translated copy uses the first one throughout.`);
    const mode = node.textAutoResize;
    const fixedBox = mode === 'NONE' || mode === 'TRUNCATE';
    const natural = measure(node, mode);
    items.push({
      key: keys[i],
      root: ref.root,
      indexPath: ref.indexPath,
      mode,
      // A fixed box keeps its own height as the limit; lines come from the text inside it.
      box: fixedBox ? { width: node.width, height: node.height, lines: natural.lines } : natural,
      fontSize: firstFontSize(node),
      fontName: firstFontName(node),
      mixed,
      align: node.textAlignHorizontal,
    });
    texts.push({
      key: keys[i],
      text: node.characters,
      context: `Figma layer "${ref.namePath.join(' / ')}", ${Math.round(node.width)}×${Math.round(node.height)}px text box`,
    });
  }

  collected = items;
  post({ type: 'collected', texts, warnings });
}

/** Place a copy of root to its right, one slot per language, and drop copies from earlier runs. */
function duplicate(root: SceneNode, language: string, slot: number): SceneNode {
  const parent = root.parent;
  const candidates = new Set<SceneNode>(figma.currentPage.children);
  if (parent && 'children' in parent) parent.children.forEach((n) => candidates.add(n as SceneNode));
  for (const old of candidates) {
    if (old.getPluginData('locin:source') === root.id && old.getPluginData('locin:lang') === language) old.remove();
  }
  // A component is copied as an instance of itself, not as a second component.
  const copy = root.type === 'COMPONENT' ? root.createInstance() : root.clone();
  const inPlace = parent && (parent.type === 'PAGE' || parent.type === 'SECTION');
  const box = root.absoluteBoundingBox;
  if (inPlace && parent) {
    parent.appendChild(copy);
    copy.x = root.x + (root.width + GAP) * slot;
    copy.y = root.y;
  } else if (box) {
    // Nested selection: the copy goes on the page, next to where the original is drawn.
    figma.currentPage.appendChild(copy);
    copy.x = box.x + (box.width + GAP) * slot;
    copy.y = box.y;
  }
  copy.name = `${root.name} — ${language}`;
  copy.setPluginData('locin:source', root.id);
  copy.setPluginData('locin:lang', language);
  return copy;
}

function markMisfit(node: TextNode, language: string, reason: string | undefined): void {
  node.strokes = [RED];
  node.strokeWeight = 1;
  node.strokeAlign = 'OUTSIDE';
  try {
    node.annotations = [{ label: `LocIn: does not fit in ${language}${reason ? `: ${reason}` : ''}` }];
  } catch {
    // Annotations are not writable everywhere; the red stroke stays.
  }
}

async function apply(languages: string[], translations: TranslationTable): Promise<void> {
  if (collected.length === 0) {
    post({ type: 'error', message: 'Nothing collected. Localize the selection again.' });
    return;
  }
  fontIndex = null;
  const warnings: string[] = [];
  const roots = [...new Set(collected.map((c) => c.root))].filter((r) => !r.removed);
  const results: LanguageResult[] = [];

  for (const [slotIndex, language] of languages.entries()) {
    const result: LanguageResult = {
      language,
      frames: [],
      counts: { fit: 0, shrunk: 0, failed: 0, missing: 0 },
      nodes: [],
      fonts: { switched: 0, missing: [] },
    };
    for (const root of roots) {
      const copy = duplicate(root, language, slotIndex + 1);
      result.frames.push(copy.id);
      const items = collected.filter((c) => c.root === root);
      for (const [i, item] of items.entries()) {
        post({ type: 'progress', message: `Fitting ${language}: ${root.name} ${i + 1}/${items.length}` });
        const target = nodeAtPath(copy, item.indexPath);
        if (!target || target.type !== 'TEXT') {
          warnings.push(`${item.key}: the layer moved since it was read; skipped.`);
          continue;
        }
        const text = translations[language]?.[item.key];
        if (text === undefined) {
          result.counts.missing += 1;
          result.nodes.push({ nodeId: target.id, key: item.key, status: 'missing', text: target.characters });
          continue;
        }
        await loadFonts(target);
        target.characters = text;
        if (item.mixed) {
          await figma.loadFontAsync(item.fontName);
          target.setRangeFontName(0, target.characters.length, item.fontName);
          target.setRangeFontSize(0, target.characters.length, item.fontSize);
        }
        // Remembered on the layer so Improve can find its LocIn string later.
        target.setPluginData('locin:key', item.key);
        target.setPluginData('locin:lang', language);
        const font = await useFallbackFont(target, text, language, item.fontName);
        if (font.switched) result.fonts.switched += 1;
        if (font.missing) result.fonts.missing.push({ nodeId: target.id, key: item.key, family: font.missing });
        const align = alignmentFor(language, item.align);
        if (align !== target.textAlignHorizontal) target.textAlignHorizontal = align;

        const outcome = await fitText({
          mode: item.mode,
          original: item.box,
          fontSize: item.fontSize,
          measure: (size) => measure(target, item.mode, size),
        });
        target.fontSize = outcome.fontSize;
        result.counts[outcome.status] += 1;
        if (outcome.status === 'failed') markMisfit(target, language, outcome.reason);
        if (outcome.status !== 'fit') {
          const row: NodeResult = {
            nodeId: target.id,
            key: item.key,
            status: outcome.status,
            text,
            fontSize: outcome.fontSize,
            originalFontSize: item.fontSize,
            reason: outcome.reason,
          };
          result.nodes.push(row);
        }
      }
    }
    results.push(result);
  }

  const failed = results.reduce((n, r) => n + r.counts.failed, 0);
  figma.notify(
    failed ? `Localized into ${languages.length} language(s); ${failed} layer(s) do not fit.` : `Localized into ${languages.length} language(s).`,
  );
  post({ type: 'applied', results, warnings });
}

/** Translated text layers in the selection: layers of copies this plugin made, found by what apply() stored on them. */
function collectImprovable(): void {
  const texts: TextNode[] = [];
  for (const n of figma.currentPage.selection) {
    if (n.type === 'TEXT') texts.push(n);
    else if ('findAllWithCriteria' in n) texts.push(...n.findAllWithCriteria({ types: ['TEXT'] }));
  }
  const items: ImprovableText[] = [];
  for (const node of new Set(texts)) {
    const key = node.getPluginData('locin:key');
    const language = node.getPluginData('locin:lang');
    if (key && language && node.characters.trim()) items.push({ nodeId: node.id, key, language, text: node.characters });
  }
  post({ type: 'improvable', items, skipped: new Set(texts).size - items.length });
}

// ponytail: sets the new text and font only; it does not fit the box again. Run Localize to re-fit.
async function applyImproved(items: ImprovedText[]): Promise<void> {
  fontIndex = null;
  const warnings: string[] = [];
  let updated = 0;
  for (const item of items) {
    const node = await figma.getNodeByIdAsync(item.nodeId);
    if (!node || node.type !== 'TEXT') {
      warnings.push('A layer was removed before its improved text arrived; skipped.');
      continue;
    }
    if (node.hasMissingFont) {
      warnings.push(`"${node.name}" uses a font that is not available here; skipped.`);
      continue;
    }
    await loadFonts(node);
    node.characters = item.text;
    const font = await useFallbackFont(node, item.text, node.getPluginData('locin:lang'), firstFontName(node));
    if (font.missing) warnings.push(`"${node.name}" needs ${font.missing}, which is not available here; its font is kept.`);
    updated += 1;
  }
  figma.notify(`Improved ${updated} layer(s).`);
  post({ type: 'improved', updated, warnings });
}
