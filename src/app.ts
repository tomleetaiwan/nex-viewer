import { NexusError, parseNexus } from './nexus.ts';
import type { Dataset } from './nexus.ts';
import { detectLocale, diagnosticMessage, t } from './i18n.ts';
import { characterTitle, colorVariables, exportHtml, exportMarkdown, exportName, formatSummary, htmlText, parseRanges, project, tableHtml } from './matrix.ts';
import type { Selection } from './matrix.ts';

const locale = detectLocale(navigator.languages, navigator.language);
document.documentElement.lang = locale;
document.title = t(locale, 'title');
const text = (key: Parameters<typeof t>[1], values?: Record<string, string | number>) => t(locale, key, values);
function element(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing element: ${id}`);
  return found;
}
function input(id: string): HTMLInputElement {
  const found = element(id);
  if (!(found instanceof HTMLInputElement)) throw new Error(`Expected input: ${id}`);
  return found;
}

let dataset: Dataset | undefined;
let draftTaxa = new Set<number>(), draftCharacters = new Set<number>();
let applied: Selection = { taxa: [], characters: [], transpose: false };
let busy = false;
let importSequence = 0;
type Filter = 'taxa' | 'characters';

const filterMarkup = (kind: Filter) => `<section class="filter">
  <div class="section-head"><h3>${text(kind)}</h3><span class="small" id="${kind}-count"></span></div>
  <label for="${kind}-search">${text(kind === 'taxa' ? 'findTaxa' : 'findCharacters')}</label>
  <input id="${kind}-search" type="search" disabled>
  <p class="small" id="${kind}-results" aria-live="polite"></p>
  <div class="actions">
    <button data-filter="${kind}" data-action="select-all" disabled>${text('selectAll')}</button>
    <button data-filter="${kind}" data-action="all" disabled>${text('allResults')}</button>
    <button data-filter="${kind}" data-action="none" disabled>${text('noResults')}</button>
    <button data-filter="${kind}" data-action="clear" disabled>${text('clear')}</button>
  </div>
  <div class="list" id="${kind}-list" role="group" aria-label="${text(kind)}"></div>
  ${kind === 'characters' ? `<div class="range">
    <label for="range">${text('range')}</label>
    <input id="range" type="text" placeholder="${text('rangeHint')}" aria-describedby="range-error" disabled>
    <button id="use-range" disabled>${text('useRange')}</button>
    <p id="range-error" role="alert" class="small"></p>
  </div>` : ''}
</section>`;

element('app').innerHTML = `<div class="shell" id="viewer">
  <header class="topline collapsible-ui" id="app-header"><span class="brand">NEXUS / MATRIX</span></header>
  <div class="masthead collapsible-ui" id="file-controls">
    <div><h1>${text('title')}</h1><p class="subtitle">${text('subtitle')}</p></div>
    <div class="file-picker"><label class="file-button" for="file">${text('open')}</label><input id="file" type="file" aria-label="${text('choose')}"></div>
  </div>
  <div id="message" class="collapsible-ui" role="status" aria-live="polite">${text('ready')}</div>
  <section id="summary" class="summary card collapsible-ui" hidden></section>
  <div class="workspace">
    <aside class="card sidebar collapsible-ui" id="filters" aria-label="${text('selection')}">
      <div class="section-head"><h2>${text('selection')}</h2><span class="small">${text('count')}</span></div>
      ${filterMarkup('taxa')}${filterMarkup('characters')}
      <div class="apply-area"><p id="pending" hidden>${text('pending')}</p><button class="primary" id="apply" disabled>${text('apply')}</button></div>
    </aside>
    <section class="card matrix-card" aria-label="${text('matrix')}">
      <div class="toolbar">
        <div><h2>${text('matrix')}</h2><span class="small" id="matrix-count">${text('noData')}</span></div>
        <div class="matrix-actions collapsible-ui" id="matrix-actions">
          <label><input type="checkbox" id="transpose" disabled>${text('transpose')}</label>
          <div class="exports"><button id="export-html" disabled>${text('exportHtml')}</button><button id="export-md" disabled>${text('exportMd')}</button></div>
        </div>
        <button id="matrix-focus" aria-expanded="true" aria-controls="app-header file-controls message summary filters matrix-actions matrix-legend">${text('maximizeMatrix')}</button>
      </div>
      <div id="table" class="table-wrap" tabindex="0" role="region" aria-label="${text('matrix')}">
        <div class="empty"><div class="empty-mark" aria-hidden="true">[ · · · ]</div>${text('intro')}</div>
      </div>
      <p class="legend collapsible-ui" id="matrix-legend">${text('legend')}</p>
    </section>
  </div>
</div>`;

let previousScroll = { left: 0, top: 0 };
function setMatrixFocus(maximized: boolean): void {
  const viewer = element('viewer');
  if (viewer.classList.contains('matrix-focus') === maximized) return;
  if (maximized) previousScroll = { left: window.scrollX, top: window.scrollY };
  viewer.classList.toggle('matrix-focus', maximized);
  const button = element('matrix-focus');
  button.textContent = text(maximized ? 'showControls' : 'maximizeMatrix');
  button.setAttribute('aria-expanded', String(!maximized));
  if (!maximized) window.scrollTo({ ...previousScroll, behavior: 'instant' });
}
element('matrix-focus').addEventListener('click', () => {
  setMatrixFocus(!element('viewer').classList.contains('matrix-focus'));
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && element('viewer').classList.contains('matrix-focus')) {
    setMatrixFocus(false);
    element('matrix-focus').focus({ preventScroll: true });
  }
});

function message(value: string, error = false): void {
  if (error) setMatrixFocus(false);
  const target = element('message');
  target.textContent = value;
  target.classList.toggle('error', error);
  target.setAttribute('role', error ? 'alert' : 'status');
}

function setBusy(value: boolean): void {
  busy = value;
  element('app').setAttribute('aria-busy', String(value));
  document.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input').forEach(control => {
    control.disabled = value || (!dataset && control.id !== 'file' && control.id !== 'matrix-focus');
  });
  updateCounts();
}

function updateCounts(): void {
  if (!dataset) return;
  element('taxa-count').textContent = text('selected', { selected: draftTaxa.size, total: dataset.taxa.length });
  element('characters-count').textContent = text('selected', { selected: draftCharacters.size, total: dataset.characters.length });
  const equal = (draft: Set<number>, current: number[]) => draft.size === current.length && current.every(id => draft.has(id));
  element('pending').hidden = equal(draftTaxa, applied.taxa) && equal(draftCharacters, applied.characters);
  const canExport = !!applied.taxa.length && !!applied.characters.length && !busy;
  for (const id of ['export-html', 'export-md']) {
    const button = element(id);
    if (button instanceof HTMLButtonElement) button.disabled = !canExport;
  }
}

function items(kind: Filter): { id: number; name: string }[] {
  if (!dataset) return [];
  return kind === 'taxa' ? dataset.taxa : dataset.characters.map((character, id) => ({ id, name: characterTitle(character, locale) }));
}

function filtered(kind: Filter): { id: number; name: string }[] {
  const query = input(`${kind}-search`).value.trim().toLowerCase();
  return items(kind).filter(item => item.name.toLowerCase().includes(query));
}

function renderList(kind: Filter): void {
  const draft = kind === 'taxa' ? draftTaxa : draftCharacters;
  const matches = filtered(kind);
  element(`${kind}-results`).textContent = text('results', { count: matches.length });
  element(`${kind}-list`).innerHTML = matches.length ? matches.map(item => `<label class="choice">
    <input type="checkbox" data-kind="${kind}" data-id="${item.id}" ${draft.has(item.id) ? 'checked' : ''}>
    <span>${htmlText(item.name)}</span></label>`).join('') : `<p class="small">${text('unavailable')}</p>`;
  updateCounts();
}

function renderSummary(data: Dataset): void {
  element('summary').hidden = false;
  element('summary').innerHTML = `<div class="stats">
    <div class="filename">${htmlText(data.filename)}</div>
    <div class="stat"><strong>${data.taxa.length}</strong><span>${text('taxa')}</span></div>
    <div class="stat"><strong>${data.characters.length}</strong><span>${text('characters')}</span></div>
  </div>
  <details><summary>${text('format')}</summary><code>${htmlText(formatSummary(data))}</code>
    <p class="small">${text('defaults')}: ${htmlText(data.format.defaults.join(', ') || text('none'))}</p>
    <p class="small">${text('raw')}</p></details>
  <details id="warnings"><summary>${text('warnings')} (${data.warnings.length})</summary>
    <ul class="diagnostics">${(data.warnings.length ? data.warnings.map(w => diagnosticMessage(locale, w)) : [text('noWarnings')]).map(w => `<li>${htmlText(w)}</li>`).join('')}</ul>
  </details>`;
}

function renderMatrix(): void {
  if (!dataset) return;
  element('matrix-count').textContent = text('matrixCount', { taxa: applied.taxa.length, characters: applied.characters.length });
  element('table').innerHTML = applied.taxa.length && applied.characters.length
    ? tableHtml(project(dataset, applied, locale)) : `<div class="empty">${text('empty')}</div>`;
  updateCounts();
}

// Yield through a paint so progress is visible before parsing or building a large table.
const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => { setTimeout(resolve, 0); }));

input('file').addEventListener('change', async () => {
  const file = input('file').files?.[0];
  if (!file) return;
  const sequence = ++importSequence;
  setBusy(true);
  message(text('loading'));
  await paint();
  try {
    let bytes: ArrayBuffer;
    try { bytes = await file.arrayBuffer(); } catch (error) {
      console.error(error);
      throw new Error(text('fileRead'));
    }
    let source: string;
    try { source = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      throw new Error(text('fileEncoding'));
    }
    const next = parseNexus(source, file.name);
    if (sequence !== importSequence) return;
    dataset = next;
    draftTaxa = new Set(next.taxa.map(taxon => taxon.id));
    draftCharacters = new Set(next.characters.map((_, i) => i));
    applied = { taxa: [...draftTaxa], characters: [...draftCharacters], transpose: false };
    input('taxa-search').value = '';
    input('characters-search').value = '';
    input('range').value = '';
    input('range').removeAttribute('aria-invalid');
    input('transpose').checked = false;
    element('range-error').textContent = '';
    element('state-colors').textContent = colorVariables(next);
    renderSummary(next);
    renderList('taxa');
    renderList('characters');
    renderMatrix();
    message(text('loaded', { file: next.filename }));
  } catch (error) {
    console.error(error);
    const detail = error instanceof NexusError ? diagnosticMessage(locale, error.diagnostic) :
      error instanceof Error && [text('fileRead'), text('fileEncoding')].includes(error.message) ? error.message : text('unexpected');
    message(`${text('failed', { file: file.name })}\n${detail}\n${dataset ? text('retained', { file: dataset.filename }) : text('noData')}`, true);
  } finally {
    input('file').value = '';
    setBusy(false);
  }
});

for (const kind of ['taxa', 'characters'] as const) {
  input(`${kind}-search`).addEventListener('input', () => renderList(kind));
  element(`${kind}-list`).addEventListener('change', event => {
    if (!(event.target instanceof HTMLInputElement)) return;
    const id = Number(event.target.dataset.id);
    const draft = kind === 'taxa' ? draftTaxa : draftCharacters;
    if (event.target.checked) draft.add(id); else draft.delete(id);
    updateCounts();
  });
}
document.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach(button => button.addEventListener('click', () => {
  const kind = button.dataset.filter === 'taxa' ? 'taxa' : 'characters';
  const draft = kind === 'taxa' ? draftTaxa : draftCharacters;
  if (button.dataset.action === 'clear') draft.clear();
  else for (const item of button.dataset.action === 'select-all' ? items(kind) : filtered(kind)) {
    if (button.dataset.action === 'all' || button.dataset.action === 'select-all') draft.add(item.id); else draft.delete(item.id);
  }
  renderList(kind);
}));

element('use-range').addEventListener('click', () => {
  if (!dataset) return;
  try {
    const ids = parseRanges(input('range').value, dataset.characters.length);
    if (ids) { draftCharacters = new Set(ids); renderList('characters'); }
    input('range').removeAttribute('aria-invalid');
    element('range-error').textContent = '';
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    input('range').setAttribute('aria-invalid', 'true');
    element('range-error').textContent = text('invalidRange', { max: dataset.characters.length });
  }
});

async function updateMatrix(change: () => void): Promise<void> {
  setBusy(true);
  message(text('working'));
  await paint();
  try {
    change();
    renderMatrix();
    message(text('applied'));
  } catch (error) {
    console.error(error);
    message(text('unexpected'), true);
  } finally { setBusy(false); }
}
element('apply').addEventListener('click', () => {
  void updateMatrix(() => {
    applied = {
      taxa: [...draftTaxa].sort((a, b) => a - b),
      characters: [...draftCharacters].sort((a, b) => a - b),
      transpose: applied.transpose
    };
  });
});
input('transpose').addEventListener('change', () => {
  const transpose = input('transpose').checked;
  void updateMatrix(() => { applied = { ...applied, transpose }; });
});

function download(extension: 'html' | 'md'): void {
  if (!dataset || !applied.taxa.length || !applied.characters.length || busy) return;
  setBusy(true);
  void paint().then(() => {
    try {
      if (!dataset) return;
      const content = extension === 'html'
        ? exportHtml(dataset, applied, locale, element('app-styles').textContent ?? '')
        : exportMarkdown(dataset, applied, locale);
      const name = exportName(dataset.filename, applied.transpose, extension);
      const url = URL.createObjectURL(new Blob([content], { type: extension === 'html' ? 'text/html;charset=utf-8' : 'text/markdown;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      message(text('exported', { file: name }));
    } catch (error) {
      console.error(error);
      message(text('exportFailed'), true);
    } finally { setBusy(false); }
  });
}
element('export-html').addEventListener('click', () => download('html'));
element('export-md').addEventListener('click', () => download('md'));
