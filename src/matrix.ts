import { stateKey } from './nexus.ts';
import type { Dataset, Character, State } from './nexus.ts';
import { t, diagnosticMessage } from './i18n.ts';
import type { Locale } from './i18n.ts';
import { themeScript } from './theme.ts';

export interface Selection { taxa: number[]; characters: number[]; transpose: boolean }
export interface Cell { text: string; color?: number }
export interface Table { headers: string[]; rows: { title: string; cells: Cell[] }[] }

export function characterTitle(character: Character, locale: Locale): string {
  return `${character.id}. ${character.name ?? t(locale, 'unnamed')}`;
}

export function stateText(state: State, character: Character, locale: Locale): string {
  const explain = (symbol: string, code = symbol) => `${code}： ${character.labels.get(symbol) ?? t(locale, 'unlabelled')}`;
  if (state.kind === 'single') return explain(state.symbols[0], state.code);
  if (state.kind === 'gap' || state.kind === 'missing') return `${state.code}： ${t(locale, state.kind)}`;
  return `${state.code}： ${t(locale, state.kind)}；${state.symbols.map(s => explain(s)).join('；')}`;
}

export function colorMaps(dataset: Dataset): Map<string, number>[] {
  return dataset.characters.map((_, c) => {
    const keys = [...new Set(dataset.matrix.map(row => stateKey(row[c])))].sort();
    return new Map(keys.map((key, index) => [key, index]));
  });
}

export function colorVariables(dataset: Dataset): string {
  const count = Math.max(1, ...colorMaps(dataset).map(map => map.size));
  // Bounded pale green mixtures keep text readable in both theme palettes.
  return `:root{${Array.from({ length: count }, (_, i) =>
    `--cp-state-${i}:color-mix(in srgb,var(--cp-success) ${8 + 22 * i / Math.max(1, count - 1)}%,var(--cp-surface));`).join('')}}`;
}

export function project(dataset: Dataset, selection: Selection, locale: Locale): Table {
  const colors = colorMaps(dataset);
  const cell = (taxon: number, character: number): Cell => {
    const state = dataset.matrix[taxon][character];
    return { text: stateText(state, dataset.characters[character], locale), color: colors[character].get(stateKey(state)) };
  };
  if (selection.transpose) return {
    headers: [t(locale, 'taxon'), ...selection.characters.map(c => characterTitle(dataset.characters[c], locale))],
    rows: selection.taxa.map(taxon => ({
      title: dataset.taxa[taxon].name, cells: selection.characters.map(character => cell(taxon, character))
    }))
  };
  return {
    headers: [t(locale, 'character'), ...selection.taxa.map(i => dataset.taxa[i].name)],
    rows: selection.characters.map(character => ({
      title: characterTitle(dataset.characters[character], locale), cells: selection.taxa.map(taxon => cell(taxon, character))
    }))
  };
}

export function htmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/\r\n?|\n/g, '<br>');
}

export function markdownText(text: string): string {
  return htmlText(text).split('<br>').map(line => line
    .replace(/\\/g, '\\\\')
    .replace(/([`*_{}\[\]()#+.!~>-])/g, '\\$1')
    .replace(/\|/g, '&#124;')).join('<br>');
}

export function tableHtml(table: Table): string {
  return `<table role="table" style="width:${table.headers.length * 240}px;table-layout:fixed"><thead role="rowgroup"><tr role="row">${table.headers.map(title => `<th role="columnheader" scope="col">${htmlText(title)}</th>`).join('')}</tr></thead><tbody role="rowgroup">${
    table.rows.map(row => `<tr role="row"><th role="rowheader" scope="row">${htmlText(row.title)}</th>${row.cells.map(cell =>
      `<td role="cell" style="background:var(--cp-state-${cell.color ?? 0})">${htmlText(cell.text)}</td>`).join('')}</tr>`).join('')
  }</tbody></table>`;
}

export function parseRanges(input: string, max: number): number[] | undefined {
  if (!input.trim()) return undefined;
  const ids = new Set<number>();
  for (const part of input.split(',')) {
    const match = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(part);
    if (!match) throw new RangeError(input);
    const first = Number(match[1]), last = Number(match[2] ?? match[1]);
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 1 || last > max || first > last) throw new RangeError(input);
    for (let i = first; i <= last; i++) ids.add(i - 1);
  }
  return [...ids].sort((a, b) => a - b);
}

export function formatSummary(dataset: Dataset): string {
  const f = dataset.format;
  return `DATATYPE=STANDARD SYMBOLS="${f.symbols.join('')}" MISSING=${f.missing} GAP=${f.gap}${
    f.matchchar ? ` MATCHCHAR=${f.matchchar}` : ''} INTERLEAVE=${f.interleave ? 'YES' : 'NO'}`;
}

export function exportName(filename: string, transpose: boolean, extension: 'html' | 'md'): string {
  const base = filename.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/[. ]+$/g, '') || 'nexus';
  return `${base}-matrix${transpose ? '-transposed' : ''}.${extension}`;
}

function metadata(dataset: Dataset, selection: Selection, locale: Locale): string[] {
  return [
    `${t(locale, 'source')}: ${dataset.filename}`,
    `${t(locale, 'taxa')}: ${selection.taxa.length} / ${dataset.taxa.length}; ${t(locale, 'characters')}: ${selection.characters.length} / ${dataset.characters.length}`,
    `${t(locale, 'direction')}: ${t(locale, selection.transpose ? 'transposedDirection' : 'defaultDirection')}`,
    `${t(locale, 'format')}: ${formatSummary(dataset)}`,
    `${t(locale, 'defaults')}: ${dataset.format.defaults.join(', ') || t(locale, 'none')}`,
    t(locale, 'raw')
  ];
}

export function exportHtml(dataset: Dataset, selection: Selection, locale: Locale, css: string): string {
  const warnings = dataset.warnings.map(w => diagnosticMessage(locale, w));
  return `<!doctype html><html lang="${locale}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${htmlText(t(locale, 'title'))}</title><script>${themeScript}</script><style>${css}\n${colorVariables(dataset)}</style></head>
<body class="export"><main><h1>${htmlText(t(locale, 'title'))}</h1>${metadata(dataset, selection, locale).map(line => `<p>${htmlText(line)}</p>`).join('')}
<h2>${htmlText(t(locale, 'warnings'))}</h2><ul>${(warnings.length ? warnings : [t(locale, 'noWarnings')]).map(w => `<li>${htmlText(w)}</li>`).join('')}</ul>
<p>${htmlText(t(locale, 'legend'))}</p><div class="table-wrap" tabindex="0" role="region" aria-label="${htmlText(t(locale, 'matrix'))}">${tableHtml(project(dataset, selection, locale))}</div></main></body></html>`;
}

export function exportMarkdown(dataset: Dataset, selection: Selection, locale: Locale): string {
  const table = project(dataset, selection, locale);
  const row = (cells: string[]) => `| ${cells.map(markdownText).join(' | ')} |`;
  return [
    `# ${markdownText(t(locale, 'title'))}`, '',
    ...metadata(dataset, selection, locale).map(markdownText), '',
    `## ${markdownText(t(locale, 'warnings'))}`, '',
    ...(dataset.warnings.length ? dataset.warnings.map(w => `- ${markdownText(diagnosticMessage(locale, w))}`) : [t(locale, 'noWarnings')]),
    '', markdownText(t(locale, 'legend')), '',
    row(table.headers), `| ${table.headers.map(() => '---').join(' | ')} |`,
    ...table.rows.map(r => row([r.title, ...r.cells.map(c => c.text)])), ''
  ].join('\n');
}
