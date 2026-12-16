// Fastest nested JSON flattener to dotted CSV (make.fun entry).
// main.ts is a one-line shim importing this file, as the rules allow.
//
// Design notes
// ------------
// Contract: the input directory holds exactly one "<id>.in" file whose
// contents are a JSON array of objects. The output is "<id>.out": a CSV
// whose header lists every flattened column name once, sorted in plain
// JavaScript string order, followed by one line per input object. Every
// line ends with a single LF, including the last one.
//
// Flattening rule: a nested plain object contributes no column of its
// own; only its leaves do, named by joining the key path with dots. An
// empty object therefore names nothing at all. Arrays are leaves: they
// stay whole as compact JSON text instead of being opened up. A null is
// also a leaf, rendered as an empty cell, but it still claims its
// column. A field an object simply lacks is an empty cell too.
//
// Name collisions are deliberate: a literal key containing a dot and
// the nested path spelling the same dotted name are the same column.
// The input guarantees one row never supplies both spellings at once,
// so a row can never fight itself over a single cell.
//
// Why a trie for nested paths: building "a.b.c" from scratch for every
// leaf of every row would allocate and hash the same string millions of
// times. Instead each distinct key path below the top level gets one
// trie node holding its finished dotted name and, once known, its
// column id. A row then walks raw keys through child maps, which are
// short strings the JSON parser already interned in practice. Top-level
// leaves skip the trie entirely and resolve their key straight through
// the column map, because their name needs no joining.
//
// All lookup objects here have a null prototype. Input keys are
// attacker-shaped as far as this program cares: "__proto__",
// "constructor" and friends must behave as ordinary column names, not
// as prototype machinery, and a null-prototype map gives exactly that.
//
// Cell rendering happens during the walk, not at print time, so each
// leaf is formatted exactly once while its value is already in hand.
// Strings pass through untouched unless they contain a comma, a double
// quote, an LF or a CR; only then are they wrapped in quotes with inner
// quotes doubled. Numbers and booleans use their plain String form,
// which matches the JSON spelling the rules demand. Arrays go through
// JSON.stringify first and then the same quoting test as strings.
//
// Rows are stored as flat pair arrays, [columnId, cell, columnId,
// cell, ...], in discovery order. That keeps per-row allocation to one
// array and defers all ordering work until the column set is final,
// which it only is after the last row has been walked: a column first
// seen in the final row still belongs in the header, sorted into place,
// with empty cells in every earlier row.
//
// Ordering: column ids are assigned in first-seen order, then the names
// are sorted once with the default comparator (UTF-16 code-unit order,
// dots included, no locale and no numeric collation). A rank array
// translates each first-seen id to its final header position, so the
// emission pass never compares strings again.
//
// Emission has two paths. Dense rows fill a holey array indexed by
// rank and join it; holes render as empty fields, which is exactly the
// missing-field rule. Wide sparse rows take the other path: when a row
// fills few of many columns, materialising a mostly-empty array per row
// wastes time proportional to the column count rather than to the data
// actually present. Those rows have their pairs insertion-sorted by
// rank (cheap, because the pair count is capped small) and are then
// stitched from their cells plus prebuilt comma-run strings covering
// the empty columns between them. The comma runs are shared across all
// rows and capped in length, so memory stays bounded no matter how
// wide the header grows; beyond the cap the dense path takes over.
//
// A row with no leaves at all (every field an empty object, or the
// object itself empty) is a line of empty cells: nCols minus one
// commas, or a truly empty line when there are no columns. An empty
// input array yields just the header line, which is empty when no
// column was ever named, still LF-terminated.
//
// Complexity is linear in the number of leaves for the walk, plus the
// one sort of distinct column names. Memory holds the parsed input,
// one pair array per row, and the finished lines; the whole output is
// assembled with a single join and written with a single write, so
// there is no per-line stream overhead and no partial-file state.
//
// The shim split is a startup optimisation the rules explicitly bless:
// Node strips types from main.ts, and keeping that file to one import
// line means the type-stripping pass touches almost nothing while this
// file is parsed as plain JavaScript. On a 1.5-second budget where
// interpreter startup is a visible slice, that difference matters.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const inDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const file = readdirSync(inDir)[0];
const rowsIn = JSON.parse(readFileSync(inDir + '/' + file, 'utf8'));

// A field is quoted exactly when it holds a comma, quote, LF or CR.
const NEED = /[,"\n\r]/;

// Column names in first-seen order; colId maps a dotted name to its id, so
// a dotted key ("a.b") and the same nested path (a.b) share one column.
// Null-prototype objects keep keys like __proto__/constructor safe.
const colNames = [];
const colId = Object.create(null);

// Trie of nested key paths below the top level: node = { n: dotted name,
// id: column id or -1, c: child nodes by raw key }. Looking a key up in
// its parent node avoids rebuilding and rehashing the dotted name for
// every leaf of every row; each name is built once per distinct path.
// Top-level leaves skip the trie and look their key up in colId directly.
const rootKids = Object.create(null);

function walk(obj, node, row) {
  const kids = node.c;
  for (const k in obj) {
    const v = obj[k];
    let child = kids[k];
    if (child === undefined) {
      child = { n: node.n + '.' + k, id: -1, c: Object.create(null) };
      kids[k] = child;
    }
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
      walk(v, child, row); // nested object ({} adds no column)
      continue;
    }
    let cell;
    if (typeof v === 'string') cell = NEED.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v;
    else if (v === null) cell = '';
    else if (typeof v === 'object') {
      const s = JSON.stringify(v); // array, kept whole
      cell = NEED.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
    } else cell = String(v); // number (JSON.stringify form) or boolean
    let id = child.id;
    if (id < 0) {
      id = colId[child.n];
      if (id === undefined) {
        id = colNames.length;
        colId[child.n] = id;
        colNames.push(child.n);
      }
      child.id = id;
    }
    row.push(id, cell);
  }
}

// Each row is a flat [columnId, cell, columnId, cell, ...] array.
const rows = new Array(rowsIn.length);
for (let i = 0; i < rowsIn.length; i++) {
  const row = [];
  const obj = rowsIn[i];
  for (const k in obj) {
    const v = obj[k];
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
      let node = rootKids[k];
      if (node === undefined) {
        node = { n: k, id: -1, c: Object.create(null) };
        rootKids[k] = node;
      }
      walk(v, node, row);
      continue;
    }
    let cell;
    if (typeof v === 'string') cell = NEED.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v;
    else if (v === null) cell = '';
    else if (typeof v === 'object') {
      const s = JSON.stringify(v);
      cell = NEED.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
    } else cell = String(v);
    let id = colId[k];
    if (id === undefined) {
      id = colNames.length;
      colId[k] = id;
      colNames.push(k);
    }
    row.push(id, cell);
  }
  rows[i] = row;
}

const nCols = colNames.length;
const sorted = colNames.slice().sort(); // JS default (UTF-16 code unit) order
const rank = new Array(nCols);
for (let i = 0; i < nCols; i++) rank[colId[sorted[i]]] = i;

// Shared comma runs, so a wide sparse row is built from its few cells plus
// comma strings for the empty columns, not an array of empty cells.
const commaCap = nCols < 8192 ? nCols : 8192;
const commas = new Array(commaCap + 1);
commas[0] = '';
for (let i = 1; i <= commaCap; i++) commas[i] = commas[i - 1] + ',';

const lines = new Array(rows.length + 1);
const header = new Array(nCols);
for (let i = 0; i < nCols; i++) {
  const s = sorted[i];
  header[i] = NEED.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
}
lines[0] = header.join(',');

for (let r = 0; r < rows.length; r++) {
  const e = rows[r];
  const k = e.length >> 1;
  if (k === 0) {
    lines[r + 1] = nCols === 0 ? '' : nCols - 1 <= commaCap ? commas[nCols - 1] : ','.repeat(nCols - 1);
  } else if (k <= 40 && nCols > k * 3 && nCols <= commaCap) {
    // Sparse: rank the entries, insertion-sort the pairs by rank, then
    // join cells with comma runs covering the empty columns between them.
    for (let i = 0; i < e.length; i += 2) e[i] = rank[e[i]];
    for (let i = 2; i < e.length; i += 2) {
      const rv = e[i], cv = e[i + 1];
      let j = i - 2;
      while (j >= 0 && e[j] > rv) {
        e[j + 2] = e[j];
        e[j + 3] = e[j + 1];
        j -= 2;
      }
      e[j + 2] = rv;
      e[j + 3] = cv;
    }
    let s = commas[e[0]] + e[1];
    let prev = e[0];
    for (let i = 2; i < e.length; i += 2) {
      s += commas[e[i] - prev] + e[i + 1];
      prev = e[i];
    }
    lines[r + 1] = s + commas[nCols - 1 - prev];
  } else {
    const cells = new Array(nCols); // holes join as empty fields
    for (let i = 0; i < e.length; i += 2) cells[rank[e[i]]] = e[i + 1];
    lines[r + 1] = cells.join(',');
  }
}

writeFileSync(outDir + '/' + file.replace(/\.in$/, '.out'), lines.join('\n') + '\n');
