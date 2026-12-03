export type DiagnosticCode =
  | 'header' | 'syntax' | 'unclosedQuote' | 'unclosedComment' | 'unsupported'
  | 'multiple' | 'dimension' | 'duplicate' | 'taxa' | 'length' | 'symbol'
  | 'group' | 'match' | 'labels' | 'ambiguous' | 'unnamed' | 'unlabelled' | 'ignored';

export interface Location { line: number; column: number }
export interface Diagnostic {
  code: DiagnosticCode;
  detail: string;
  location?: Location;
  taxon?: string;
  character?: number;
}

export class NexusError extends Error {
  readonly diagnostic: Diagnostic;
  constructor(diagnostic: Diagnostic) {
    super(`${diagnostic.code}: ${diagnostic.detail}`);
    this.name = 'NexusError';
    this.diagnostic = diagnostic;
  }
}

interface Token extends Location { value: string; quoted: boolean; endLine: number }
interface Command { name: string; token: Token; args: Token[] }
interface Block { name: string; commands: Command[]; token: Token }
export type StateKind = 'single' | 'polymorphic' | 'uncertain' | 'missing' | 'gap';
export interface State { kind: StateKind; code: string; symbols: string[] }
interface LocatedState { state: State | 'match'; token: Token }
export interface Character { id: number; name?: string; labels: Map<string, string> }
export interface Format {
  datatype: 'STANDARD';
  symbols: string[];
  missing: string;
  gap: string;
  matchchar?: string;
  interleave: boolean;
  defaults: string[];
}
export interface Dataset {
  filename: string;
  taxa: { id: number; name: string }[];
  characters: Character[];
  matrix: State[][];
  format: Format;
  warnings: Diagnostic[];
  ignoredBlocks: string[];
}

function fail(code: DiagnosticCode, detail = '', token?: Location, context: Partial<Diagnostic> = {}): never {
  throw new NexusError({ code, detail, location: token, ...context });
}

function lex(input: string): Token[] {
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const tokens: Token[] = [];
  let index = 0, line = 1, column = 1;
  const advance = () => {
    const ch = text[index++];
    if (ch === '\n') { line++; column = 1; } else { column++; }
    return ch;
  };
  while (index < text.length) {
    const ch = text[index];
    if (/\s/.test(ch)) { advance(); continue; }
    const position = { line, column };
    if (ch === '[') {
      let depth = 1;
      advance();
      while (index < text.length && depth) {
        const c = advance();
        if (c === '[') depth++;
        if (c === ']') depth--;
      }
      if (depth) fail('unclosedComment', '', position);
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = advance();
      let value = '', closed = false;
      while (index < text.length) {
        const c = advance();
        if (c !== quote) { value += c; continue; }
        if (quote === "'" && text[index] === "'") { value += advance(); continue; }
        closed = true;
        break;
      }
      if (!closed) fail('unclosedQuote', '', position);
      tokens.push({ ...position, value, quoted: true, endLine: line });
    } else if (';=,(){}'.includes(ch)) {
      tokens.push({ ...position, value: advance(), quoted: false, endLine: line });
    } else {
      let value = '';
      while (index < text.length && !/[\s[\];=,(){}'"]/.test(text[index])) value += advance();
      if (!value) fail('syntax', ch, position);
      tokens.push({ ...position, value, quoted: false, endLine: line });
    }
  }
  return tokens;
}

function blocks(tokens: Token[]): Block[] {
  if (!tokens[0] || tokens[0].value.toUpperCase() !== '#NEXUS' || tokens[0].quoted) fail('header');
  const result: Block[] = [];
  let index = 1;
  while (index < tokens.length) {
    const begin = tokens[index++];
    const name = tokens[index++];
    if (begin.quoted || begin.value.toUpperCase() !== 'BEGIN' || !name || tokens[index++]?.value !== ';') {
      fail('syntax', 'BEGIN …;', begin);
    }
    const block: Block = { name: name.value.toUpperCase(), commands: [], token: begin };
    let closed = false;
    while (index < tokens.length) {
      const first = tokens[index++];
      if (first.quoted) fail('syntax', first.value, first);
      const args: Token[] = [];
      while (index < tokens.length && (tokens[index].quoted || tokens[index].value !== ';')) args.push(tokens[index++]);
      if (index >= tokens.length) fail('syntax', ';', first);
      index++;
      const keyword = first.value.toUpperCase();
      if (keyword === 'END' || keyword === 'ENDBLOCK') {
        if (args.length) fail('syntax', keyword, first);
        closed = true;
        break;
      }
      block.commands.push({ name: keyword, token: first, args });
    }
    if (!closed) fail('syntax', 'END;', begin);
    result.push(block);
  }
  return result;
}

function one(block: Block, name: string): Command | undefined {
  const matches = block.commands.filter(command => command.name === name);
  if (matches.length > 1) fail('duplicate', name, matches[1].token);
  return matches[0];
}

function assignments(command: Command | undefined): Map<string, { token: Token; value?: Token }> {
  const result = new Map<string, { token: Token; value?: Token }>();
  const args = command?.args ?? [];
  for (let i = 0; i < args.length;) {
    const token = args[i++];
    const key = token.value.toUpperCase();
    if (token.quoted || !/^[A-Z]+$/.test(key)) fail('syntax', token.value, token);
    let value: Token | undefined;
    if (args[i]?.value === '=') {
      i++;
      value = args[i++];
      if (!value || (!value.quoted && '=;,(){}'.includes(value.value))) fail('syntax', key, token);
    }
    if (result.has(key)) fail('duplicate', key, token);
    result.set(key, { token, value });
  }
  return result;
}

function dimensions(block: Block): { ntax?: number; nchar?: number } {
  const result: { ntax?: number; nchar?: number } = {};
  for (const [key, entry] of assignments(one(block, 'DIMENSIONS'))) {
    if (key === 'NEWTAXA' && !entry.value) continue;
    if (key !== 'NTAX' && key !== 'NCHAR') fail('unsupported', key, entry.token);
    const value = Number(entry.value?.value);
    if (!/^\d+$/.test(entry.value?.value ?? '') || !Number.isSafeInteger(value) || value <= 0) fail('dimension', key, entry.token);
    result[key === 'NTAX' ? 'ntax' : 'nchar'] = value;
  }
  return result;
}

function readFormat(command?: Command): Format {
  const settings = assignments(command);
  const supported = new Set(['DATATYPE', 'SYMBOLS', 'MISSING', 'GAP', 'MATCHCHAR', 'INTERLEAVE', 'RESPECTCASE']);
  for (const [key, { token }] of settings) if (!supported.has(key)) fail('unsupported', key, token);
  const value = (key: string, fallback?: string) => {
    const entry = settings.get(key);
    if (entry && !entry.value) fail('syntax', `${key}=`, entry.token);
    return entry?.value?.value ?? fallback;
  };
  const flag = (key: string) => {
    const entry = settings.get(key);
    if (!entry) return false;
    const text = entry.value?.value.toUpperCase() ?? 'YES';
    if (text !== 'YES' && text !== 'NO') fail('syntax', key, entry.token);
    return text === 'YES';
  };
  if (value('DATATYPE', 'STANDARD')?.toUpperCase() !== 'STANDARD') fail('unsupported', 'DATATYPE', command?.token);
  if (flag('RESPECTCASE')) fail('unsupported', 'RESPECTCASE', settings.get('RESPECTCASE')?.token);
  const symbols = [...value('SYMBOLS', '01')!.replace(/\s/g, '')].map(s => s.toUpperCase());
  const missing = value('MISSING', '?')!;
  const gap = value('GAP', '-')!;
  const matchchar = value('MATCHCHAR');
  const all = [...symbols, missing.toUpperCase(), gap.toUpperCase(), ...(matchchar ? [matchchar.toUpperCase()] : [])];
  if (!symbols.length || all.some(s => [...s].length !== 1 || /[\s[\];=,(){}'"]/.test(s)) || new Set(all).size !== all.length) {
    fail('symbol', 'FORMAT', command?.token);
  }
  return {
    datatype: 'STANDARD', symbols, missing, gap, matchchar, interleave: flag('INTERLEAVE'),
    defaults: ['DATATYPE', 'SYMBOLS', 'MISSING', 'GAP'].filter(key => !settings.has(key))
  };
}

const label = (token: Token) => token.quoted ? token.value : token.value.replace(/_/g, ' ');
function readLabels(command?: Command): string[] {
  return (command?.args ?? []).map(token => {
    if (!token.quoted && /^[=,(){};]$/.test(token.value)) fail('labels', token.value, token);
    const value = label(token);
    if (!value.length) fail('labels', '', token);
    return value;
  });
}

function states(tokens: Token[], format: Format, taxon: string, offset = 0): LocatedState[] {
  const units = tokens.flatMap(token => {
    if (token.quoted) fail('symbol', token.value, token, { taxon });
    return [...token.value].map((value, i) => ({ ...token, value, column: token.column + i }));
  });
  const result: LocatedState[] = [];
  const normalize = (text: string) => text.toUpperCase();
  for (let i = 0; i < units.length; i++) {
    const token = units[i], raw = token.value, c = normalize(raw);
    const context = { taxon, character: offset + result.length + 1 };
    if (raw === '(' || raw === '{') {
      const end = raw === '(' ? ')' : '}';
      const symbols: string[] = [], rawSymbols: string[] = [];
      while (++i < units.length && units[i].value !== end) {
        const member = normalize(units[i].value);
        if (!format.symbols.includes(member)) fail('group', units[i].value, units[i], context);
        symbols.push(member);
        rawSymbols.push(units[i].value);
      }
      if (i >= units.length || !symbols.length) fail('group', raw, token, context);
      result.push({ token, state: { kind: raw === '(' ? 'polymorphic' : 'uncertain', code: raw + rawSymbols.join('') + end, symbols } });
    } else if (format.matchchar && c === normalize(format.matchchar)) {
      result.push({ token, state: 'match' });
    } else if (c === normalize(format.missing)) {
      result.push({ token, state: { kind: 'missing', code: raw, symbols: [] } });
    } else if (c === normalize(format.gap)) {
      result.push({ token, state: { kind: 'gap', code: raw, symbols: [] } });
    } else if (format.symbols.includes(c)) {
      result.push({ token, state: { kind: 'single', code: raw, symbols: [c] } });
    } else {
      fail('symbol', raw, token, context);
    }
  }
  return result;
}

function matrix(command: Command, format: Format, ntax: number, nchar: number, taxa: string[]): Map<string, LocatedState[]> {
  const lines: Token[][] = [];
  let previous: Token | undefined;
  for (const token of command.args) {
    if (!previous || previous.endLine !== token.line) lines.push([]);
    lines[lines.length - 1].push(token);
    previous = token;
  }
  const rows = new Map<string, LocatedState[]>();
  const add = (name: string, seq: Token[], token: Token, append: boolean) => {
    if (!name || (taxa.length && !taxa.includes(name))) fail('taxa', name, token);
    if (!append && rows.has(name)) fail('duplicate', name, token);
    const existing = rows.get(name) ?? [];
    const parsed = states(seq, format, name, existing.length);
    if (!parsed.length) fail('length', name, token, { taxon: name });
    rows.set(name, [...existing, ...parsed]);
    if (existing.length + parsed.length > nchar) fail('length', `${existing.length + parsed.length} / ${nchar}`, token, { taxon: name });
  };
  if (format.interleave) {
    if (!lines.length || lines.length % ntax !== 0) fail('ambiguous', 'INTERLEAVE', command.token);
    const order: string[] = [];
    for (let start = 0; start < lines.length; start += ntax) {
      const part = lines.slice(start, start + ntax);
      const named = start === 0 || part.every(line => rows.has(label(line[0])));
      if (start > 0) {
        const anyNamed = part.some(line => rows.has(label(line[0])));
        // A state-looking taxon label in an unlabeled segment has two possible readings.
        const stateLooking = (token: Token) => !token.quoted && [...token.value].every(c =>
          [...format.symbols, format.missing.toUpperCase(), format.gap.toUpperCase(), format.matchchar?.toUpperCase()].includes(c.toUpperCase()));
        if ((anyNamed && !named) || (named && part.every(line => stateLooking(line[0])))) {
          fail('ambiguous', 'INTERLEAVE', part[0][0]);
        }
      }
      const seen = new Set<string>();
      const lengths: number[] = [];
      part.forEach((line, i) => {
        const name = named ? label(line[0]) : order[i];
        if (seen.has(name)) fail('duplicate', name, line[0]);
        seen.add(name);
        if (start === 0) order.push(name);
        const before = rows.get(name)?.length ?? 0;
        add(name, named ? line.slice(1) : line, line[0], start > 0);
        lengths.push(rows.get(name)!.length - before);
      });
      if (new Set(lengths).size !== 1) fail('ambiguous', 'INTERLEAVE', part[0][0]);
    }
  } else {
    // Sequential matrices are whitespace-delimited; physical lines need not match taxa.
    const args = command.args;
    for (let i = 0; i < args.length;) {
      const nameToken = args[i++], name = label(nameToken), seq: Token[] = [];
      let count = 0;
      while (i < args.length && count < nchar) {
        const token = args[i++];
        if (token.quoted) fail('length', `${count} / ${nchar}`, token, { taxon: name });
        seq.push(token);
        if (token.value === '(' || token.value === '{') {
          const end = token.value === '(' ? ')' : '}';
          while (i < args.length && args[i].value !== end) seq.push(args[i++]);
          if (i >= args.length) fail('group', token.value, token, { taxon: name, character: count + 1 });
          seq.push(args[i++]);
          count++;
        } else {
          count += [...token.value].length;
        }
      }
      add(name, seq, nameToken, false);
    }
  }
  if (rows.size !== ntax) fail('taxa', `${rows.size} / ${ntax}`, command.token);
  for (const [name, seq] of rows) {
    if (seq.length !== nchar) fail('length', `${seq.length} / ${nchar}`, seq[0]?.token ?? command.token, { taxon: name });
  }
  return rows;
}

export function stateKey(state: State): string {
  return `${state.kind}:${[...new Set(state.symbols)].sort().join('')}`;
}

export function parseNexus(input: string, filename = ''): Dataset {
  const allBlocks = blocks(lex(input));
  const dataBlocks = allBlocks.filter(block => block.name === 'DATA' || block.name === 'CHARACTERS');
  if (dataBlocks.length !== 1) fail(dataBlocks.length > 1 ? 'multiple' : 'syntax', 'MATRIX', dataBlocks[1]?.token);
  const data = dataBlocks[0];
  const taxaBlocks = allBlocks.filter(block => block.name === 'TAXA');
  if (taxaBlocks.length > 1) fail('multiple', 'TAXA', taxaBlocks[1].token);
  const taxaBlock = taxaBlocks[0];
  for (const block of [data, ...(taxaBlock ? [taxaBlock] : [])]) {
    const supported = block.name === 'TAXA' ? ['DIMENSIONS', 'TAXLABELS', 'TITLE'] :
      ['DIMENSIONS', 'FORMAT', 'TAXLABELS', 'CHARLABELS', 'STATELABELS', 'MATRIX', 'TITLE'];
    for (const command of block.commands) if (!supported.includes(command.name)) fail('unsupported', command.name, command.token);
  }
  const dims = dimensions(data), taxDims = taxaBlock ? dimensions(taxaBlock) : {};
  if (dims.ntax && taxDims.ntax && dims.ntax !== taxDims.ntax) fail('dimension', 'NTAX', data.token);
  const localTaxa = one(data, 'TAXLABELS');
  const externalTaxa = taxaBlock && one(taxaBlock, 'TAXLABELS');
  if (localTaxa && externalTaxa) fail('duplicate', 'TAXLABELS', localTaxa.token);
  const taxa = readLabels(localTaxa ?? externalTaxa);
  if (new Set(taxa).size !== taxa.length) fail('duplicate', 'TAXLABELS', (localTaxa ?? externalTaxa)?.token);
  const ntax = dims.ntax ?? taxDims.ntax ?? (taxa.length || undefined);
  const nchar = dims.nchar;
  if (!ntax || !nchar) fail('dimension', 'NTAX / NCHAR', data.token);
  if (taxa.length && taxa.length !== ntax) fail('taxa', 'NTAX / TAXLABELS', data.token);
  const format = readFormat(one(data, 'FORMAT'));
  const names = readLabels(one(data, 'CHARLABELS'));
  if (names.length > nchar) fail('labels', 'CHARLABELS / NCHAR', data.token);
  const characters: Character[] = Array.from({ length: nchar }, (_, i) => ({ id: i + 1, name: names[i], labels: new Map() }));
  const stateLabels = one(data, 'STATELABELS');
  const seen = new Set<number>();
  let segment: Token[] = [];
  const applySegment = () => {
    if (!segment.length) fail('labels', 'STATELABELS', stateLabels?.token);
    const first = segment[0], id = Number(first.value);
    if (first.quoted || !/^\d+$/.test(first.value) || !Number.isSafeInteger(id) || id < 1 || id > nchar || seen.has(id)) {
      fail('labels', first.value, first);
    }
    seen.add(id);
    const labels = readLabels({ name: 'STATELABELS', token: first, args: segment.slice(1) });
    if (labels.length > format.symbols.length) fail('labels', 'STATELABELS / SYMBOLS', first, { character: id });
    labels.forEach((text, i) => characters[id - 1].labels.set(format.symbols[i], text));
    segment = [];
  };
  for (const token of stateLabels?.args ?? []) {
    if (!token.quoted && token.value === ',') applySegment(); else segment.push(token);
  }
  if (segment.length) applySegment();
  const matrixCommand = one(data, 'MATRIX');
  if (!matrixCommand) fail('syntax', 'MATRIX', data.token);
  const rows = matrix(matrixCommand, format, ntax, nchar, taxa);
  const order = taxa.length ? taxa : [...rows.keys()];
  const reference = rows.get(order[0])!;
  const warnings: Diagnostic[] = [];
  const warned = new Set<string>();
  const resolved = order.map(name => rows.get(name)!.map((item, index): State => {
    const ref = reference[index];
    if (item.state === 'match' && ref.state === 'match') {
      fail('match', format.matchchar, item.token, { taxon: name, character: index + 1 });
    }
    const state = item.state === 'match' ? ref.state : item.state;
    if (state === 'match') fail('match', '', item.token);
    for (const symbol of state.symbols) {
      const key = `${index}:${symbol}`;
      if (!characters[index].labels.has(symbol) && !warned.has(key)) {
        warned.add(key);
        warnings.push({ code: 'unlabelled', detail: symbol, location: item.token, taxon: name, character: index + 1 });
      }
    }
    return state;
  }));
  for (const character of characters) {
    if (!character.name) warnings.push({ code: 'unnamed', detail: '', character: character.id });
  }
  const ignoredBlocks = [...new Set(allBlocks.filter(block => ![data, taxaBlock].includes(block)).map(block => block.name))];
  if (ignoredBlocks.length) warnings.push({ code: 'ignored', detail: ignoredBlocks.join(', ') });
  return {
    filename, taxa: order.map((name, id) => ({ id, name })), characters, matrix: resolved,
    format, warnings, ignoredBlocks
  };
}
