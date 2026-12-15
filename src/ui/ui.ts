/** The plugin window: settings, the Localize button, and the results. */
import { LocinApi, describeError, type Project } from './api';
import { improveTexts } from './improve';
import { translateTexts } from './pipeline';
import { figmaFileName } from '../shared/keys';
import { LANGUAGES, languageName, normalizeLanguage, targetLanguages } from '../shared/languages';
import {
  DEFAULT_API_BASE,
  type CollectedText,
  type LanguageResult,
  type NodeResult,
  type SelectionSummary,
  type Settings,
  type ToMain,
  type ToUi,
} from '../shared/messages';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const els = {
  docName: $('doc-name'),
  apiKey: $<HTMLInputElement>('api-key'),
  saveKey: $<HTMLButtonElement>('save-key'),
  apiBase: $<HTMLInputElement>('api-base'),
  project: $<HTMLSelectElement>('project'),
  reload: $<HTMLButtonElement>('reload-projects'),
  source: $<HTMLSelectElement>('source'),
  targets: $('targets'),
  selection: $('selection'),
  localize: $<HTMLButtonElement>('localize'),
  instruction: $<HTMLInputElement>('instruction'),
  improve: $<HTMLButtonElement>('improve'),
  progress: $('progress'),
  error: $('error'),
  errorTitle: $('error-title'),
  errorDetail: $('error-detail'),
  notes: $<HTMLUListElement>('notes'),
  results: $('results'),
};

let settings: Settings = {
  apiKey: '',
  apiBase: DEFAULT_API_BASE,
  projectId: null,
  sourceLanguage: 'en',
  languages: [],
};
let documentName = '';
let selection: SelectionSummary = { roots: 0, texts: 0 };
let projects: Project[] = [];
let busy = false;
/** Resolves when the main thread answers a collect or apply request. */
let pending: { resolve: (m: ToUi) => void } | null = null;

const send = (msg: ToMain) => parent.postMessage({ pluginMessage: msg }, '*');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Only LocIn's own API, or a local backend while developing. */
function safeApiBase(value: string): string {
  const v = value.trim().replace(/\/+$/, '');
  return /^https:\/\/api\.locin\.dev$|^http:\/\/localhost(:\d+)?$/.test(v) ? v : DEFAULT_API_BASE;
}

function save(): void {
  send({ type: 'save-settings', settings });
}

function api(): LocinApi {
  return new LocinApi(settings.apiBase, settings.apiKey);
}

function showError(err: unknown): void {
  const { title, detail } = describeError(err);
  els.errorTitle.textContent = title;
  els.errorDetail.textContent = detail;
  els.error.hidden = false;
}

function clearMessages(): void {
  els.error.hidden = true;
  els.notes.hidden = true;
  els.notes.replaceChildren();
}

function addNote(text: string): void {
  els.notes.append(el('li', undefined, text));
  els.notes.hidden = false;
}

function setProgress(text: string): void {
  els.progress.textContent = text;
}

function renderLanguages(): void {
  els.source.replaceChildren(
    ...LANGUAGES.map((l) => {
      const o = el('option', undefined, l.code);
      o.value = l.code;
      o.title = l.name;
      o.selected = l.code === settings.sourceLanguage;
      return o;
    }),
  );
  els.targets.replaceChildren(
    ...LANGUAGES.map((l) => {
      const b = el('button', 'keycap', l.code);
      b.type = 'button';
      b.title = l.name;
      const isSource = l.code === settings.sourceLanguage;
      b.disabled = isSource;
      b.setAttribute('aria-pressed', String(!isSource && settings.languages.includes(l.code)));
      b.addEventListener('click', () => {
        const on = settings.languages.includes(l.code);
        settings.languages = on ? settings.languages.filter((c) => c !== l.code) : [...settings.languages, l.code];
        save();
        renderLanguages();
      });
      return b;
    }),
  );
  updateButton();
}

function renderProjects(): void {
  if (!settings.apiKey) {
    els.project.replaceChildren(el('option', undefined, 'Save an API key first'));
    els.project.disabled = true;
    return;
  }
  if (projects.length === 0) {
    els.project.replaceChildren(el('option', undefined, 'No projects. Create one in LocIn.'));
    els.project.disabled = true;
    return;
  }
  els.project.disabled = false;
  els.project.replaceChildren(
    ...projects.map((p) => {
      const o = el('option', undefined, p.canEdit ? p.name : `${p.name} (view only)`);
      o.value = String(p.id);
      o.disabled = !p.canEdit;
      return o;
    }),
  );
  const keep = projects.find((p) => p.id === settings.projectId && p.canEdit) ?? projects.find((p) => p.canEdit);
  settings.projectId = keep?.id ?? null;
  if (keep) els.project.value = String(keep.id);
  updateButton();
}

async function loadProjects(): Promise<void> {
  if (!settings.apiKey) return renderProjects();
  els.project.disabled = true;
  els.project.replaceChildren(el('option', undefined, 'Loading projects…'));
  try {
    projects = await api().listProjects();
    els.error.hidden = true;
  } catch (err) {
    projects = [];
    showError(err);
  }
  renderProjects();
}

function updateButton(): void {
  const targets = targetLanguages(settings.languages, settings.sourceLanguage);
  els.selection.textContent =
    selection.roots === 0
      ? 'Select one or more frames.'
      : `${selection.roots} frame${selection.roots === 1 ? '' : 's'} · ${selection.texts} text layer${selection.texts === 1 ? '' : 's'}`;
  els.localize.disabled =
    busy || !settings.apiKey || !settings.projectId || targets.length === 0 || selection.texts === 0;
  els.improve.disabled = busy || !settings.apiKey || !settings.projectId || selection.texts === 0;
  els.localize.textContent = busy
    ? 'Localizing…'
    : targets.length
      ? `Localize selection into ${targets.length} language${targets.length === 1 ? '' : 's'}`
      : 'Pick a language to translate to';
}

/** Ask the main thread for something and wait for its answer (or an error). */
function request(msg: ToMain): Promise<ToUi> {
  return new Promise((resolve) => {
    pending = { resolve };
    send(msg);
  });
}

async function localize(): Promise<void> {
  const languages = targetLanguages(settings.languages, settings.sourceLanguage);
  if (busy || !settings.projectId || languages.length === 0) return;
  busy = true;
  clearMessages();
  els.results.hidden = true;
  updateButton();
  try {
    setProgress('Reading text layers…');
    const collected = await request({ type: 'collect' });
    if (collected.type === 'error') throw new Error(collected.message);
    if (collected.type !== 'collected') return;
    collected.warnings.forEach(addNote);
    const texts: CollectedText[] = collected.texts;
    if (texts.length === 0) throw new Error('The selection has no text layers with text.');

    const fileName = figmaFileName(documentName);
    const result = await translateTexts(
      { api: api(), onProgress: setProgress },
      { projectId: settings.projectId, fileName, sourceLanguage: settings.sourceLanguage, languages, texts },
    );
    result.warnings.forEach(addNote);

    setProgress('Duplicating frames and fitting text…');
    const applied = await request({ type: 'apply', languages, translations: result.translations });
    if (applied.type === 'error') throw new Error(applied.message);
    if (applied.type !== 'applied') return;
    applied.warnings.forEach(addNote);
    if (applied.results.some((r) => r.counts.shrunk + r.counts.failed > 0)) {
      addNote(
        'Text that does not fit is shrunk, not shortened. For shorter text, select the layers in the copy, type "shorter" and click Improve.',
      );
    }
    renderResults(applied.results, {
      fileName,
      created: result.created,
      updated: result.updated,
      requested: result.requested,
    });
    setProgress('');
  } catch (err) {
    setProgress('');
    showError(err);
  } finally {
    busy = false;
    updateButton();
  }
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Rewrite the stored translations of the selected localized layers and put the new text into them. */
async function improve(): Promise<void> {
  if (busy || !settings.projectId) return;
  busy = true;
  clearMessages();
  updateButton();
  try {
    setProgress('Reading the selection…');
    const found = await request({ type: 'collect-improve' });
    if (found.type === 'error') throw new Error(found.message);
    if (found.type !== 'improvable') return;
    if (found.items.length === 0) {
      throw new Error('Select a localized copy (or text layers in one) that this plugin made. Layers localized by an older version must be localized again first.');
    }
    if (found.skipped) addNote(`${plural(found.skipped, 'text layer')} skipped: not in a copy this plugin made.`);

    const result = await improveTexts(
      { api: api(), onProgress: setProgress },
      {
        projectId: settings.projectId,
        fileName: figmaFileName(documentName),
        instruction: els.instruction.value,
        items: found.items,
      },
    );
    if (result.updates.length) {
      const applied = await request({ type: 'apply-improved', items: result.updates });
      if (applied.type === 'error') throw new Error(applied.message);
      if (applied.type === 'improved') applied.warnings.forEach(addNote);
    }
    addNote(`Improved ${plural(result.updates.length, 'layer')}.`);
    if (result.unchanged) addNote(`${plural(result.unchanged, 'translation')} kept as it was.`);
    if (result.notStored) addNote(`${plural(result.notStored, 'layer')} skipped: no translation stored in this LocIn project. Localize first.`);
    result.rejected.forEach(addNote);
    setProgress('');
    if (result.stopped) showError(result.stopped);
  } catch (err) {
    setProgress('');
    showError(err);
  } finally {
    busy = false;
    updateButton();
  }
}

function statusLine(n: NodeResult): string {
  switch (n.status) {
    case 'shrunk':
      return `Shrunk ${n.originalFontSize}px → ${n.fontSize}px`;
    case 'failed':
      return `Doesn't fit: ${n.reason ?? 'too long'}`;
    case 'missing':
      return 'No translation came back; the source text is kept.';
    default:
      return '';
  }
}

function renderResults(
  results: LanguageResult[],
  info: { fileName: string; created: number; updated: number; requested: number },
): void {
  els.results.replaceChildren();
  els.results.append(el('h2', undefined, 'Results'));
  els.results.append(
    el(
      'p',
      'summary',
      `${info.fileName}: ${info.created} new, ${info.updated} updated strings · ${info.requested} translation${info.requested === 1 ? '' : 's'} requested`,
    ),
  );
  for (const r of results) {
    const box = el('details', 'lang');
    if (r.counts.failed > 0) box.open = true;
    const head = el('summary');
    const cap = el('span', 'keycap static', r.language);
    cap.title = languageName(r.language);
    const counts = el('span', 'counts');
    counts.append(
      el('span', 'ok', `${r.counts.fit} fit`),
      el('span', 'shrunk', `${r.counts.shrunk} shrunk`),
      el('span', 'bad', `${r.counts.failed} don't fit`),
    );
    if (r.counts.missing) counts.append(el('span', undefined, `${r.counts.missing} missing`));
    if (r.fonts.switched) counts.append(el('span', undefined, `${plural(r.fonts.switched, 'font')} switched`));
    if (r.fonts.missing.length) box.open = true;
    head.append(cap, counts);
    box.append(head);

    const order = { failed: 0, missing: 1, shrunk: 2, fit: 3 } as const;
    const list = el('ul', 'nodes');
    for (const n of [...r.nodes].sort((a, b) => order[a.status] - order[b.status])) {
      const li = el('li');
      const b = el('button', `node ${n.status}`);
      b.type = 'button';
      b.title = 'Select this layer';
      b.append(el('span', 'k', n.key), el('span', 't', n.text), el('span', 'r', statusLine(n)));
      b.addEventListener('click', () => send({ type: 'select-node', nodeId: n.nodeId }));
      li.append(b);
      list.append(li);
    }
    for (const m of r.fonts.missing) {
      const li = el('li');
      const b = el('button', 'node missing');
      b.type = 'button';
      b.title = 'Select this layer';
      b.append(el('span', 'k', m.key), el('span', 'r', `Font kept: ${m.family} is not available here.`));
      b.addEventListener('click', () => send({ type: 'select-node', nodeId: m.nodeId }));
      li.append(b);
      list.append(li);
    }
    if (list.childElementCount) box.append(list);
    els.results.append(box);
  }
  els.results.hidden = false;
}

window.onmessage = (event: MessageEvent<{ pluginMessage?: ToUi }>) => {
  const msg = event.data?.pluginMessage;
  if (!msg) return;
  switch (msg.type) {
    case 'init':
      settings = { ...msg.settings, apiBase: safeApiBase(msg.settings.apiBase) };
      settings.sourceLanguage = normalizeLanguage(settings.sourceLanguage) ?? 'en';
      documentName = msg.documentName;
      selection = msg.selection;
      els.docName.textContent = figmaFileName(documentName);
      els.docName.title = 'LocIn file for this Figma document';
      els.apiKey.value = settings.apiKey;
      els.apiBase.value = settings.apiBase;
      renderLanguages();
      void loadProjects();
      break;
    case 'selection':
      selection = msg.selection;
      updateButton();
      break;
    case 'progress':
      setProgress(msg.message);
      break;
    case 'collected':
    case 'applied':
    case 'improvable':
    case 'improved':
    case 'error':
      if (pending) {
        const p = pending;
        pending = null;
        p.resolve(msg);
      } else if (msg.type === 'error') {
        showError(new Error(msg.message));
      }
      break;
  }
};

els.saveKey.addEventListener('click', () => {
  const key = els.apiKey.value.trim();
  if (key && !key.startsWith('lk_')) {
    showError(new Error('LocIn API keys start with "lk_".'));
    return;
  }
  settings.apiKey = key;
  settings.apiBase = safeApiBase(els.apiBase.value);
  els.apiBase.value = settings.apiBase;
  save();
  void loadProjects();
});
els.apiKey.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') els.saveKey.click();
});
els.reload.addEventListener('click', () => void loadProjects());
els.project.addEventListener('change', () => {
  settings.projectId = Number(els.project.value) || null;
  save();
  updateButton();
});
els.source.addEventListener('change', () => {
  settings.sourceLanguage = els.source.value;
  save();
  renderLanguages();
});
els.localize.addEventListener('click', () => void localize());
els.improve.addEventListener('click', () => void improve());
els.instruction.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') els.improve.click();
});

send({ type: 'ready' });
