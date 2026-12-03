import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseNexus, NexusError, stateKey } from '../src/nexus.ts';

const data = (body: string, dimensions = 'NTAX=2 NCHAR=3', format = '') =>
  `#NEXUS BEGIN DATA; DIMENSIONS ${dimensions}; FORMAT DATATYPE=STANDARD ${format}; ${body} END;`;

test('repository sample retains every taxon, character and cell', () => {
  const source = readFileSync(new URL('../2009-early-and-middle-devonian-phacopidae-of-south-moroccan.nex', import.meta.url), 'utf8');
  const result = parseNexus(source, 'sample.nex');
  assert.equal(result.taxa.length, 29);
  assert.equal(result.characters.length, 40);
  assert.equal(result.matrix.flat().length, 1160);
  assert.equal(result.characters[31].name, "'Marginulation'");
  assert.equal(result.characters[0].labels.get('1'), '56.0-60.9%');
  assert.equal(result.matrix[0][0].code, '1');
  // Independent extraction of this non-interleaved fixture detects dropped/reordered cells.
  const rows = [...source.matchAll(/^\s*'([^']+)'\s+([0-6?]{40})\s*$/gm)];
  assert.equal(rows.length, 29);
  rows.forEach((row, i) => {
    assert.equal(result.taxa[i].name, row[1]);
    assert.equal(result.matrix[i].map(state => state.code).join(''), row[2]);
  });
  assert.deepEqual(result.ignoredBlocks, ['ASSUMPTIONS']);
});

test('quoted punctuation, nested comments, underscores and SYMBOLS order', () => {
  const result = parseNexus(data(`
    [a [nested] comment] CHARLABELS 'a[b],;_''x' other_name last;
    STATELABELS 1 'two,;' 'one [literal]' 'zero', 3 'two',;
    MATRIX
    unquoted_taxon 210
    'quoted_taxon' 012
    ;`, undefined, 'SYMBOLS="210"'));
  assert.equal(result.taxa[0].name, 'unquoted taxon');
  assert.equal(result.taxa[1].name, 'quoted_taxon');
  assert.equal(result.characters[0].name, "a[b],;_'x");
  assert.equal(result.characters[1].name, 'other name');
  assert.equal(result.characters[0].labels.get('2'), 'two,;');
  assert.equal(result.characters[0].labels.get('1'), 'one [literal]');
});

test('compound states count once and match follows first TAXLABELS taxon, not matrix order', () => {
  const result = parseNexus(`#NEXUS BEGIN TAXA; DIMENSIONS NTAX=2; TAXLABELS a b; END;
    BEGIN CHARACTERS; DIMENSIONS NCHAR=5;
    FORMAT SYMBOLS="01" MATCHCHAR=. MISSING=X GAP=~;
    MATRIX
    b . . . . .
    a (10) {01} X ~ 1
    ; END;`);
  assert.equal(result.matrix[1].length, 5);
  assert.deepEqual(result.matrix[1], result.matrix[0]);
  assert.equal(result.matrix[0][0].kind, 'polymorphic');
  assert.equal(result.matrix[0][1].kind, 'uncertain');
  assert.equal(result.matrix[0][2].kind, 'missing');
  assert.equal(result.matrix[0][3].kind, 'gap');
  assert.equal(stateKey(result.matrix[0][0]), stateKey({ kind: 'polymorphic', code: '(01)', symbols: ['0', '1'] }));
  assert.notEqual(stateKey(result.matrix[0][0]), stateKey(result.matrix[0][1]));
});

test('interleaved segments support named, reordered and unnamed later blocks', () => {
  for (const later of ['a 10\nb 01', '10\n01', 'b 01\na 10']) {
    const result = parseNexus(data(`MATRIX\na 01\nb 10\n\n${later}\n;`, 'NTAX=2 NCHAR=4', 'INTERLEAVE'));
    assert.equal(result.matrix[0].map(s => s.code).join(''), '0110');
    assert.equal(result.matrix[1].map(s => s.code).join(''), '1001');
  }
  const multiline = parseNexus(data("MATRIX\n'a\nname' 01\nb 10\n\n10\n01\n;", 'NTAX=2 NCHAR=4', 'INTERLEAVE=YES'));
  assert.equal(multiline.taxa[0].name, 'a\nname');
  assert.equal(multiline.matrix[0].map(s => s.code).join(''), '0110');
});

test('sequential continuation and UTF-8 BOM', () => {
  const result = parseNexus('\uFEFF' + data('MATRIX\na 01\n0\nb 1{01}0\n;'));
  assert.equal(result.matrix[0].length, 3);
  assert.equal(result.matrix[1][1].kind, 'uncertain');
  const inline = parseNexus(data("MATRIX 'a' 01(10) 'b' 1{01}0;"));
  assert.equal(inline.matrix[0][2].kind, 'polymorphic');
  assert.equal(inline.matrix[1][1].kind, 'uncertain');
});

test('rejects invalid input rather than truncating, padding or interpreting unsupported settings', () => {
  const invalid = [
    data('MATRIX\na 01\nb 010\n;'),
    data('MATRIX\na 0100\nb 010\n;'),
    data('MATRIX\na 010\na 010\n;'),
    data('MATRIX\na 020\nb 010\n;'),
    data('MATRIX\na ()10\nb 010\n;'),
    data('MATRIX\na (0?)10\nb 010\n;'),
    data('MATRIX\na {01)10\nb 010\n;'),
    data('MATRIX\na (0(1))10\nb 010\n;'),
    data('MATRIX\na .10\nb 010\n;', undefined, 'MATCHCHAR=.'),
    data('MATRIX\na 010\nb 010\n;', undefined, 'TOKENS'),
    data('MATRIX\na 010\nb 010\n;', undefined, 'RESPECTCASE'),
    data('MATRIX\na 010\nb 010\n;', undefined, 'EQUATE="A=(01)"'),
    data('MATRIX\na 010\nb 010\n;', undefined, 'TRANSPOSE'),
    data('MATRIX\na 010\nb 010\n;', undefined, 'MISSING=0'),
    data('STATELABELS 4 x; MATRIX\na 010\nb 010\n;'),
    data('STATELABELS 1 x, 1 y; MATRIX\na 010\nb 010\n;'),
    data("CHARLABELS 'unclosed; MATRIX\na 010\nb 010\n;"),
    data('[unclosed MATRIX\na 010\nb 010\n;'),
    data('CHARSTATELABELS 1 foo; MATRIX\na 010\nb 010\n;'),
    data('MATRIX\na 010\nb 010\n;') + ' BEGIN DATA; DIMENSIONS NTAX=1 NCHAR=1; MATRIX a 0; END;'
  ];
  for (const source of invalid) {
    assert.throws(() => parseNexus(source), NexusError, source);
  }
});

test('sparse labels warn without inventing state descriptions', () => {
  const result = parseNexus(data('CHARLABELS first; STATELABELS 1 zero; MATRIX\na 010\nb 101\n;'));
  assert.equal(result.characters[1].name, undefined);
  assert.equal(result.characters[0].labels.get('1'), undefined);
  assert.ok(result.warnings.some(warning => warning.code === 'unnamed'));
  assert.ok(result.warnings.some(warning => warning.code === 'unlabelled'));
});
