import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNexus, stateKey } from '../src/nexus.ts';
import { detectLocale } from '../src/i18n.ts';
import { colorMaps, differingCharacters, project, exportHtml, exportMarkdown, exportName, htmlText, markdownText } from '../src/matrix.ts';
import { marked } from 'marked';

const dataset = () => parseNexus(`#NEXUS BEGIN DATA; DIMENSIONS NTAX=4 NCHAR=3;
  FORMAT SYMBOLS="01";
  CHARLABELS 'A <script>&|_*' second third;
  STATELABELS 1 'zero' 'one', 2 'line
two <br>' 'other';
  MATRIX
  'a|<b>' (01)0?
  b (10)1-
  c {01}01
  d 1?0
  ; END;`, 'test.nex');

test('locale priority, variants and fallback', () => {
  for (const language of ['zh-TW', 'zh-Hant', 'zh-CN', 'zh-Hans', 'ZH-hk', 'zh']) assert.equal(detectLocale([language]), 'zh-Hant');
  assert.equal(detectLocale(['en-US']), 'en');
  assert.equal(detectLocale(['fr-FR', 'zh-TW', 'en-US']), 'zh-Hant');
  assert.equal(detectLocale(['fr-FR', 'en-GB', 'zh-TW']), 'en');
  assert.equal(detectLocale(['fr-FR']), 'en');
  assert.equal(detectLocale(), 'en');
  assert.equal(detectLocale([], 'zh-TW'), 'zh-Hant');
  assert.equal(detectLocale(undefined, 'en'), 'en');
});

test('transpose preserves full cell text and per-character color grouping', () => {
  const data = dataset(), selection = { taxa: [0, 1, 2], characters: [0, 2], transpose: false };
  const normal = project(data, selection, 'en');
  const transposed = project(data, { ...selection, transpose: true }, 'en');
  assert.equal(transposed.headers[0], 'Taxon');
  assert.equal(normal.headers.length, 4);
  for (let c = 0; c < 2; c++) for (let taxon = 0; taxon < 3; taxon++) assert.deepEqual(normal.rows[c].cells[taxon], transposed.rows[taxon].cells[c]);
  const colors = colorMaps(data)[0];
  assert.equal(colors.get(stateKey(data.matrix[0][0])), colors.get(stateKey(data.matrix[1][0])));
  assert.notEqual(colors.get(stateKey(data.matrix[0][0])), colors.get(stateKey(data.matrix[2][0])));
  assert.equal(normal.rows[0].cells[0].color, project(data, { taxa: [0], characters: [0], transpose: false }, 'en').rows[0].cells[0].color);
  assert.match(normal.rows[0].cells[0].text, /Polymorphic/);
  assert.match(project(data, selection, 'zh-Hant').rows[0].cells[0].text, /多態/);
  assert.match(normal.rows[1].cells[0].text, /Missing/);
});

test('safe HTML/Markdown output preserves selection, Unicode, literals and newlines', () => {
  const data = dataset(), selection = { taxa: [0, 1], characters: [0, 1], transpose: true };
  const html = exportHtml(data, selection, 'en', '');
  const md = exportMarkdown(data, selection, 'en');
  assert.match(html, /lang="en"/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>&/);
  assert.match(html, /line<br>two &lt;br&gt;/);
  assert.equal((html.match(/<td /g) ?? []).length, 4);
  assert.equal(md.split('\n').filter(line => line.startsWith('|')).length, 4);
  assert.match(md, /&#124;/);
  assert.match(md, /\\_\\\*/);
  assert.match(md, /line<br>two &lt;br&gt;/);
  const rendered = marked.parse(md, { async: false, gfm: true });
  assert.equal((rendered.match(/<td>/g) ?? []).length, 6);
  assert.equal((rendered.match(/<th>/g) ?? []).length, 3);
  assert.doesNotMatch(rendered, /<script>|<b>/);
  assert.match(rendered, /line<br>two &lt;br&gt;/);
  assert.equal(htmlText(`"'&<>\n`), '&quot;&#39;&amp;&lt;&gt;<br>');
  assert.equal(markdownText('a\\b|c\n<br>'), 'a\\\\b&#124;c<br>&lt;br&gt;');
  assert.equal(exportName('a:b?.nex', true, 'html'), 'ab-matrix-transposed.html');
});

test('differing characters use selected taxa and complete states without mutating selection', () => {
  const data = parseNexus(`#NEXUS BEGIN DATA; DIMENSIONS NTAX=4 NCHAR=7;
    MATRIX
    a 0?0?(01)(01)0
    b 0-1-(10){01}0
    c 10??(01)(01)1
    d 0?0?(01)(01)0
    ; END;`);
  const selection = { taxa: [0, 1], characters: [0, 1, 2, 3, 4, 5, 6], transpose: false };
  const before = structuredClone(selection);
  assert.deepEqual(differingCharacters(data, selection), [2, 5]);
  assert.deepEqual(differingCharacters(data, { ...selection, transpose: true }), [2, 5]);
  assert.deepEqual(differingCharacters(data, { ...selection, taxa: [0, 2] }), [0, 6]);
  assert.deepEqual(differingCharacters(data, { ...selection, taxa: [0, 3] }), []);
  assert.deepEqual(differingCharacters(data, { ...selection, characters: [5, 0, 2] }), [5, 2]);
  for (const taxa of [[], [0], [1]]) {
    assert.deepEqual(differingCharacters(data, { ...selection, taxa }), []);
  }
  assert.deepEqual(differingCharacters(data, { ...selection, characters: [] }), []);
  assert.deepEqual(selection, before);
});

test('difference comparison ignores custom missing and gap symbols', () => {
  const data = parseNexus(`#NEXUS BEGIN DATA; DIMENSIONS NTAX=3 NCHAR=3;
    FORMAT MISSING=X GAP=~;
    MATRIX a X00 b ~X1 c 0~X; END;`);
  assert.deepEqual(differingCharacters(data, { taxa: [0, 1, 2], characters: [0, 1, 2], transpose: false }), [2]);
});
