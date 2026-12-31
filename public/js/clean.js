// Finds problems in the data and applies the choices the user makes.
import { inferColumn, isBlank } from './tables.js';

const TOTAL = /^(grand|sub|net|overall)?[\s-]*totals?\b[\s:]*$|^(grand|sub)[\s-]*total\b/i;
const keyOf = (v) => (v instanceof Date ? v.toISOString() : typeof v === 'string' ? v.toLowerCase() : String(v));
const mode = (list) => { const n = new Map(); list.forEach((v) => n.set(v, (n.get(v) || 0) + 1)); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null; };
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;

const isTotalRow = (r) => r.c.some((v) => typeof v === 'string' && TOTAL.test(v));

function duplicateRows(rows) {
  const seen = new Set(), out = [];
  rows.forEach((r, i) => {
    const k = r.c.map(keyOf).join('\u0001');
    if (seen.has(k)) out.push(i); else seen.add(k);
  });
  return out;
}

function spellings(rows, k) {
  const groups = new Map();
  for (const r of rows) {
    const v = r.c[k];
    if (typeof v !== 'string') continue;
    const key = v.toLowerCase().replace(/[.\s_-]+/g, ' ').trim();
    if (!groups.has(key)) groups.set(key, new Map());
    const g = groups.get(key);
    g.set(v, (g.get(v) || 0) + 1);
  }
  const map = new Map(), examples = [];
  for (const g of groups.values()) {
    if (g.size < 2) continue;
    // Most used spelling wins; on a tie prefer Title Case.
    const best = [...g].sort((a, b) => b[1] - a[1] || (/^[A-Z][a-z]/.test(b[0]) - /^[A-Z][a-z]/.test(a[0])))[0][0];
    for (const v of g.keys()) if (v !== best) map.set(v, best);
    examples.push(`${[...g.keys()].join(', ')} → ${best}`);
  }
  return { map, examples };
}

function outliers(col) {
  const v = col.values.filter((x) => x != null).sort((a, b) => a - b);
  if (v.length < 12) return [];
  const q = (p) => v[Math.floor((v.length - 1) * p)];
  const iqr = q(0.75) - q(0.25);
  if (!iqr) return [];
  const lo = q(0.25) - 3 * iqr, hi = q(0.75) + 3 * iqr;
  const hits = [];
  col.values.forEach((x, i) => { if (x != null && (x < lo || x > hi)) hits.push(i); });
  return hits.length <= Math.max(3, v.length * 0.02) ? hits : []; // many "outliers" just means a wide spread
}

const infer = (src, rows, opts) => src.headers.map((h, i) => inferColumn(h, rows.map((r) => r.c[i]), rows.map((r) => r.t[i]), opts));

/** Each issue: { id, icon, title, why, rows, examples?, options: [{id,label}], pick } */
export function findIssues(src, opts) {
  const issues = [];
  const add = (x) => issues.push(x);

  const totals = src.rows.map((r, i) => (isTotalRow(r) ? i : -1)).filter((i) => i >= 0);
  if (totals.length) add({
    id: 'totals', icon: '∑', title: plural(totals.length, 'total row'), why: 'Counting these would double your numbers.', rows: totals,
    options: [{ id: 'remove', label: 'Remove' }, { id: 'keep', label: 'Keep' }], pick: 'remove',
  });

  const skip = new Set(totals);
  const at = src.rows.map((r, i) => i).filter((i) => !skip.has(i));
  const rows = at.map((i) => src.rows[i]);
  const cols = infer(src, rows, opts);

  const dup = duplicateRows(rows);
  if (dup.length) add({
    id: 'duplicates', icon: '⧉', title: `${plural(dup.length, 'repeated row')}`, why: 'Exactly the same as another row.', rows: dup.map((i) => at[i]),
    options: [{ id: 'remove', label: 'Remove copies' }, { id: 'keep', label: 'Keep all' }], pick: 'remove',
  });

  cols.forEach((c, k) => {
    if (c.type === 'category' || c.type === 'text') {
      const s = spellings(rows, k);
      if (s.map.size) add({
        id: `spelling:${c.name}`, col: k, icon: 'Aa', title: `${c.name}: same name, written differently`, why: 'These would show as separate bars.',
        rows: rows.map((r, i) => (s.map.has(r.c[k]) ? at[i] : -1)).filter((i) => i >= 0), examples: s.examples.slice(0, 4),
        options: [{ id: 'merge', label: 'Join together' }, { id: 'keep', label: 'Keep separate' }], pick: 'merge',
      });
    }
  });

  cols.forEach((c, k) => {
    if (c.bad.length) add({
      id: `bad:${c.name}`, col: k, icon: '?', title: `${c.name}: ${plural(c.bad.length, 'odd value')}`,
      why: `Expected ${c.type === 'number' ? 'a number' : 'a date'}, found something else.`,
      rows: c.bad.map((i) => at[i]), examples: [[...new Set(c.bad.map((i) => String(rows[i].c[k])))].slice(0, 4).join(', ')],
      options: [{ id: 'blank', label: 'Make empty' }, ...(c.type === 'number' ? [{ id: 'zero', label: 'Fill with 0' }, { id: 'average', label: 'Fill with average' }] : []), { id: 'remove', label: 'Remove rows' }], pick: 'blank',
    });
  });

  cols.forEach((c, k) => {
    const hits = [];
    rows.forEach((r, i) => { if (isBlank(r.c[k])) hits.push(at[i]); });
    if (!hits.length) return;
    const options = [];
    if (c.type === 'number') options.push({ id: 'zero', label: 'Fill with 0' }, { id: 'average', label: 'Fill with average' });
    if (c.type === 'category' || c.type === 'text') options.push({ id: 'unknown', label: 'Fill with “Unknown”' });
    if (c.type === 'category' || c.type === 'period') options.push({ id: 'common', label: 'Fill with most common' });
    options.push({ id: 'previous', label: 'Same as above' }, { id: 'remove', label: 'Remove rows' }, { id: 'keep', label: 'Leave empty' });
    add({ id: `blank:${c.name}`, col: k, icon: '▢', title: `${c.name}: ${plural(hits.length, 'empty cell')}`, why: `${Math.max(1, Math.round((hits.length / rows.length) * 100))}% of this column is empty.`, rows: hits, options, pick: 'keep' });
  });

  cols.forEach((c, k) => {
    if (c.type !== 'number') return;
    const hits = outliers(c);
    if (hits.length) add({
      id: `outlier:${c.name}`, col: k, icon: '⚡', title: `${c.name}: ${plural(hits.length, 'unusual value')}`, why: 'Far bigger or smaller than the rest. Real, or a typing mistake?',
      rows: hits.map((i) => at[i]), examples: [hits.slice(0, 4).map((i) => rows[i].t[k] || String(rows[i].c[k])).join(', ')],
      options: [{ id: 'keep', label: 'Keep' }, { id: 'remove', label: 'Remove rows' }], pick: 'keep',
    });
  });
  return issues;
}

/** Returns new headers and rows. The original data is never changed. */
export function applyChoices(src, issues, choices, dropped = new Set(), opts) {
  const pick = (id) => choices[id] ?? issues.find((x) => x.id === id)?.pick;
  const gone = new Set();
  const dropCols = new Set(dropped);
  const byName = new Map(src.headers.map((h, i) => [h, i]));
  const rows = src.rows.map((r) => ({ c: [...r.c], t: [...r.t], line: r.line }));

  for (const x of issues) {
    const choice = pick(x.id), [kind, ...rest] = x.id.split(':'), k = byName.get(rest.join(':'));
    if (choice === 'remove') x.rows.forEach((i) => gone.add(i));
    else if (choice === 'column') dropCols.add(src.headers[k]);
    else if (choice === 'blank') x.rows.forEach((i) => { rows[i].c[k] = null; rows[i].t[k] = ''; });
    else if (choice === 'merge') {
      const { map } = spellings(src.rows, k);
      rows.forEach((r) => { if (map.has(r.c[k])) r.t[k] = r.c[k] = map.get(r.c[k]); });
    } else if (choice === 'previous') {
      x.rows.forEach((i) => { // top to bottom, so a run of empty cells fills too
        let up = i - 1;
        while (up >= 0 && (gone.has(up) || isTotalRow(rows[up]))) up--;
        if (up >= 0 && rows[up].c[k] != null) { rows[i].c[k] = rows[up].c[k]; rows[i].t[k] = rows[up].t[k]; }
      });
    } else if (['zero', 'average', 'unknown', 'common'].includes(choice)) {
      let fill = choice === 'zero' ? 0 : 'Unknown';
      if (choice === 'common') fill = mode(src.rows.filter((r, i) => !gone.has(i) && !isTotalRow(r) && !isBlank(r.c[k])).map((r) => r.c[k]));
      if (choice === 'average') {
        const live = src.rows.filter((r, i) => !gone.has(i) && !isTotalRow(r));
        const v = inferColumn(src.headers[k], live.map((r) => r.c[k]), [], opts).values.filter((n) => typeof n === 'number');
        const mean = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
        fill = mean == null ? null : Math.abs(mean) >= 1000 ? Math.round(mean) : +mean.toPrecision(4);
      }
      x.rows.forEach((i) => { rows[i].c[k] = fill; rows[i].t[k] = ''; });
    }
  }
  let live = rows.filter((r, i) => !gone.has(i));
  // Joining spellings can reveal more copies.
  if (pick('duplicates') === 'remove') { const d = new Set(duplicateRows(live)); live = live.filter((r, i) => !d.has(i)); }
  const keep = src.headers.map((h, i) => i).filter((i) => !dropCols.has(src.headers[i]));
  return {
    headers: keep.map((i) => src.headers[i]),
    rows: live.map((r) => ({ c: keep.map((i) => r.c[i]), t: keep.map((i) => r.t[i]), line: r.line })),
    removedRows: src.rows.length - live.length,
  };
}
