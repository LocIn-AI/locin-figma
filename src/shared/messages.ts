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

export interface LanguageResult {
  language: string;
  frames: string[];
  counts: Record<NodeStatus, number>;
  /** Shrunk, failed and missing nodes; fitting ones are only counted. */
  nodes: NodeResult[];
}

export type ToMain =
  | { type: 'ready' }
  | { type: 'save-settings'; settings: Settings }
  | { type: 'collect' }
  | { type: 'apply'; languages: string[]; translations: TranslationTable }
  | { type: 'select-node'; nodeId: string };

export type ToUi =
  | { type: 'init'; settings: Settings; documentName: string; selection: SelectionSummary }
  | { type: 'selection'; selection: SelectionSummary }
  | { type: 'collected'; texts: CollectedText[]; warnings: string[] }
  | { type: 'progress'; message: string }
  | { type: 'applied'; results: LanguageResult[]; warnings: string[] }
  | { type: 'error'; message: string };
