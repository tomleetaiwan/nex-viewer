import type { Diagnostic } from './nexus.ts';

export type Locale = 'en' | 'zh-Hant';
const en = {
  title: 'NEXUS Matrix Viewer', subtitle: 'Morphological characters, in perspective.',
  open: 'Open NEXUS file', choose: 'Choose a local .nex or .nexus file',
  intro: 'Compare taxa and characters. Your data stays on this device.',
  ready: 'Open a NEXUS file to begin.', loading: 'Reading and validating…',
  loaded: 'Loaded {file}', failed: 'Could not import {file}.', retained: 'Still showing {file}.',
  noData: 'No dataset is loaded.', source: 'Source', taxa: 'Taxa', characters: 'Characters', taxon: 'Taxon',
  character: 'Character (original number and name)', selected: '{selected} / {total} selected',
  findTaxa: 'Search taxa', findCharacters: 'Search character names', search: 'Search',
  results: '{count} results', selectAll: 'Select all', allResults: 'Select results', noResults: 'Deselect results',
  clear: 'Clear all', range: 'Character numbers', rangeHint: 'e.g. 1,3,7-10',
  useRange: 'Select numbers', invalidRange: 'Enter valid numbers or ascending ranges between 1 and {max}.',
  apply: 'Apply selection', pending: 'Unapplied changes — the table and exports still use the last applied selection.',
  applied: 'Selection applied.', transpose: 'Transpose', direction: 'Orientation',
  defaultDirection: 'Characters × Taxa', transposedDirection: 'Taxa × Characters',
  exportHtml: 'Export HTML', exportMd: 'Export Markdown', exported: 'Downloaded {file}.',
  exportFailed: 'Export failed. Please try again or choose a smaller selection.',
  empty: 'Select at least one taxon and one character, then apply the selection.',
  matrix: 'Character matrix', matrixCount: '{taxa} taxa · {characters} characters',
  maximizeMatrix: 'Maximize matrix', showControls: 'Show controls',
  selection: 'Selection', warnings: 'Warnings', noWarnings: 'No warnings.',
  format: 'Effective FORMAT', defaults: 'Defaults used', none: 'None', ignored: 'Ignored blocks',
  raw: 'Showing the original MATRIX. Analysis weights, exclusions and commands are not applied.',
  unnamed: 'Unnamed character', unlabelled: 'State description not provided',
  missing: 'Missing', gap: 'Gap / not applicable', polymorphic: 'Polymorphic', uncertain: 'Uncertain',
  legend: 'Shading distinguishes complete states within one character only. It does not imply magnitude, quality or correspondence across characters. Refer to the original paper for the biological meaning of missing and gap / not applicable states.',
  line: 'Line', column: 'column', number: 'Character', error: 'Error', fileEncoding: 'The file must be valid UTF-8.',
  fileRead: 'The file could not be read.', unexpected: 'An unexpected processing error occurred.',
  unavailable: 'No matching items.', count: 'Selected / total',
  working: 'Updating matrix…'
};
type Key = keyof typeof en;
const zh: Record<Key, string> = {
  title: 'NEXUS 特徵矩陣檢視器', subtitle: '以清晰的視角，比較形態特徵。',
  open: '開啟 NEXUS 檔案', choose: '選擇本機 .nex 或 .nexus 檔案',
  intro: '選取物種與特徵進行比較，資料只留在您的裝置。',
  ready: '開啟 NEXUS 檔案以開始使用。', loading: '正在讀取與驗證…',
  loaded: '已載入 {file}', failed: '無法匯入 {file}。', retained: '目前仍顯示 {file}。',
  noData: '尚未載入資料。', source: '來源', taxa: '物種', characters: '特徵', taxon: '物種',
  character: '特徵（原始編號與名稱）', selected: '已選 {selected} / {total}',
  findTaxa: '搜尋物種名稱', findCharacters: '搜尋特徵名稱', search: '搜尋',
  results: '{count} 筆搜尋結果', selectAll: '全選', allResults: '全選搜尋結果', noResults: '取消搜尋結果選取',
  clear: '清除全部選取', range: '特徵編號', rangeHint: '例如 1,3,7-10',
  useRange: '選取編號', invalidRange: '請輸入 1 至 {max} 的有效編號或遞增區間。',
  apply: '套用選取', pending: '有待套用變更 — 矩陣與匯出仍使用上次套用的選取。',
  applied: '已套用選取。', transpose: '轉置', direction: '方向',
  defaultDirection: '特徵 × 物種', transposedDirection: '物種 × 特徵',
  exportHtml: '匯出 HTML', exportMd: '匯出 Markdown', exported: '已下載 {file}。',
  exportFailed: '匯出失敗，請重試或縮小選取範圍。',
  empty: '請至少選取一個物種與一個特徵，再套用選取。',
  matrix: '特徵矩陣', matrixCount: '{taxa} 個物種 · {characters} 個特徵',
  maximizeMatrix: '最大化矩陣', showControls: '顯示控制項',
  selection: '選取條件', warnings: '警告', noWarnings: '沒有警告。',
  format: '有效 FORMAT', defaults: '採用的預設值', none: '無', ignored: '略過的區塊',
  raw: '顯示原始 MATRIX；不套用分析權重、排除設定或分析指令。',
  unnamed: '未命名特徵', unlabelled: '未提供狀態說明',
  missing: '缺失值', gap: '間隙/不適用', polymorphic: '多態', uncertain: '不確定',
  legend: '底色僅區分同一特徵內的完整狀態，不表示大小或優劣，也不代表跨特徵對應；缺失與間隙／不適用的生物學意義須參考原始論文。',
  line: '行', column: '欄', number: '特徵', error: '錯誤', fileEncoding: '檔案必須使用有效的 UTF-8 編碼。',
  fileRead: '無法讀取檔案。', unexpected: '處理時發生非預期錯誤。',
  unavailable: '沒有符合的項目。', count: '已選／總數',
  working: '正在更新矩陣…'
};

export function detectLocale(languages?: readonly string[], language?: string): Locale {
  const list = languages?.length ? languages : language ? [language] : [];
  for (const tag of list) {
    if (/^zh(?:-|$)/i.test(tag)) return 'zh-Hant';
    if (/^en(?:-|$)/i.test(tag)) return 'en';
  }
  return 'en';
}

export function t(locale: Locale, key: Key, values: Record<string, string | number> = {}): string {
  return (locale === 'en' ? en : zh)[key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? `{${name}}`));
}

const diagnosticText: Record<Diagnostic['code'], [string, string]> = {
  header: ['Expected #NEXUS header.', '缺少 #NEXUS 檔頭。'],
  syntax: ['Invalid or incomplete syntax.', '語法無效或不完整。'],
  unclosedQuote: ['Unclosed quoted text.', '引號文字未閉合。'],
  unclosedComment: ['Unclosed comment.', '註解未閉合。'],
  unsupported: ['Unsupported setting or command.', '不支援的設定或指令。'],
  multiple: ['Multiple matrices or TAXA blocks are not supported.', '本版不支援多矩陣或多個 TAXA 區塊。'],
  dimension: ['Invalid or inconsistent dimensions.', '資料維度無效或不一致。'],
  duplicate: ['Duplicate name or declaration.', '名稱或宣告重複。'],
  taxa: ['Taxon list and MATRIX do not agree.', '物種清單與 MATRIX 不一致。'],
  length: ['State count does not equal NCHAR.', '完整狀態數不等於 NCHAR。'],
  symbol: ['Invalid state symbol or FORMAT symbol configuration.', '狀態符號或 FORMAT 符號設定無效。'],
  group: ['Invalid polymorphic or uncertain group.', '多態或不確定群組無效。'],
  match: ['MATCHCHAR cannot reference a missing or matching reference state.', 'MATCHCHAR 的參照不存在或本身也是匹配符號。'],
  labels: ['Invalid labels or character index.', '標籤或特徵編號無效。'],
  ambiguous: ['Ambiguous or incomplete interleaved matrix.', '交錯矩陣的分段不完整或無法唯一判讀。'],
  unnamed: ['Unnamed character.', '未命名特徵。'],
  unlabelled: ['State description not provided.', '未提供狀態說明。'],
  ignored: ['Blocks were not applied.', '以下區塊未套用。']
};

export function diagnosticMessage(locale: Locale, diagnostic: Diagnostic): string {
  const parts = [diagnosticText[diagnostic.code][locale === 'en' ? 0 : 1]];
  if (diagnostic.detail) parts.push(diagnostic.detail);
  if (diagnostic.taxon) parts.push(`${t(locale, 'taxon')}: ${diagnostic.taxon}`);
  if (diagnostic.character) parts.push(`${t(locale, 'number')}: ${diagnostic.character}`);
  if (diagnostic.location) parts.push(`${t(locale, 'line')} ${diagnostic.location.line}, ${t(locale, 'column')} ${diagnostic.location.column}`);
  return parts.join(' · ');
}
