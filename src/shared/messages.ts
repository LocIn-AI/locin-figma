/** Messages between the plugin's main thread (code.ts) and its UI iframe (ui.ts). */
import type { FitStatus } from './fit';
import type { TranslationTable } from './plan';

export const DEFAULT_API_BASE = 'https://api.locin.dev';

export interface Settings {
  apiKey: string;
  /** Origin only; the plugin adds /api/v1. */
  apiBase: string;
  projectId: number | null;
  sourceLanguage: string;
  languages: string[];
}

export interface SelectionSummary {
  roots: number;
  texts: number;
}

/** One text layer, as the UI sends it to LocIn. */
export interface CollectedText {
  key: string;
  text: string;
  context: string;
}

export type NodeStatus = FitStatus | 'missing';

export interface NodeResult {
  /** The text node in the localized copy; select it with select-node. */
  nodeId: string;
  key: string;
  status: NodeStatus;
  text: string;
  fontSize?: number;
  originalFontSize?: number;
  reason?: string;
}

/** A layer whose text needs a font for its script that is not available in this Figma. */
export interface FontMiss {
  nodeId: string;
  key: string;
  /** The family the plugin looked for, e.g. "Noto Sans Thai". */
  family: string;
}

export interface FontReport {
  /** Layers moved to a Noto family because their font does not cover the script. */
  switched: number;
  /** Layers that kept their font because that family is not available. */
  missing: FontMiss[];
}

export interface LanguageResult {
  language: string;
  frames: string[];
  counts: Record<NodeStatus, number>;
  /** Shrunk, failed and missing nodes; fitting ones are only counted. */
  nodes: NodeResult[];
  fonts: FontReport;
}

/** A translated layer in a localized copy, as the main thread finds it in the selection. */
export interface ImprovableText {
  nodeId: string;
  key: string;
  language: string;
  text: string;
}

export interface ImprovedText {
  nodeId: string;
  text: string;
}

export type ToMain =
  | { type: 'ready' }
  | { type: 'save-settings'; settings: Settings }
  | { type: 'collect' }
  | { type: 'apply'; languages: string[]; translations: TranslationTable }
  | { type: 'collect-improve' }
  | { type: 'apply-improved'; items: ImprovedText[] }
  | { type: 'select-node'; nodeId: string };

export type ToUi =
  | { type: 'init'; settings: Settings; documentName: string; selection: SelectionSummary }
  | { type: 'selection'; selection: SelectionSummary }
  | { type: 'collected'; texts: CollectedText[]; warnings: string[] }
  | { type: 'progress'; message: string }
  | { type: 'applied'; results: LanguageResult[]; warnings: string[] }
  /** skipped: selected text layers that are not in a copy this plugin made. */
  | { type: 'improvable'; items: ImprovableText[]; skipped: number }
  | { type: 'improved'; updated: number; warnings: string[] }
  | { type: 'error'; message: string };
