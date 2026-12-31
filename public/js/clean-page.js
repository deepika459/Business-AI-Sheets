// The "fix my data" screen: the whole sheet, with problems coloured and quick fixes.
import { h } from './charts.js';
import { createGrid, settle } from './grid.js';
import { findIssues, applyChoices } from './clean.js';
import { inferColumn, isBlank, parseNumber } from './tables.js';
import { fmt } from './insights.js';

const KIND = { totals: 'warn', duplicates: 'warn', spelling: 'warn', outlier: 'warn', blank: 'bad', bad: 'bad' };
const kindOf = (x) => x.id.split(':')[0];

/** work is the editable copy: { headers, rows, ignored, undo, start }. The file on disk is never touched. */
export const startWork = (src) => ({ headers: src.headers, rows: src.rows, ignored: new Set(), undo: [], start: src.rows.length, src });

export function cleanPage({ S, opts, onDone, onSheet, toast }) {
  const file = S.file, sheet = file.sheets[S.sheet], w = (S.work[S.sheet] ??= startWork(sheet.src));
  let issues = [], open = [], marks = new Map(), only = false, view = [], timer, stale = false, cols = [];
  const all = new Map(); // remembers "all the same" ticks

  const scan = () => {
    clearTimeout(timer); stale = false;
    issues = findIssues(w, opts); open = issues.filter((x) => !w.ignored.has(x.id));
    marks = new Map();
    for (const x of open) for (const i of x.rows) { if (!marks.has(i)) marks.set(i, []); marks.get(i).push(x); }
    cols = w.headers.map((n, k) => inferColumn(n, w.rows.slice(0, 2000).map((r) => r.c[k]), w.rows.slice(0, 2000).map((r) => r.t[k]), opts));
    view = w.rows.map((_, i) => i); if (only) view = view.filter((i) => marks.has(i));
  };
  // Zeros the person chose to fill in should not come back as "unusual".
  const accept = (x, a) => { const id = `outlier:${w.headers[x.col]}`; if (a === 'zero' && !issues.some((y) => y.id === id)) w.ignored.add(id); };
  const redraw = () => { scan(); grid.refresh(); side(); };
  const remember = () => {
    const { headers, rows } = w, ignored = new Set(w.ignored);
    w.undo.push(() => { w.headers = headers; w.rows = rows; w.ignored = ignored; });
    if (w.undo.length > (w.rows.length > 5000 ? 5 : 40)) w.undo.shift();
  };
  const fresh = (id) => { if (stale) scan(); return issues.find((x) => x.id === id); };

  /** Fixes one problem, for every row it affects or just one. */
  function fix(id, action, row) {
    grid.commit();
    const x = fresh(id); if (!x) return redraw();
    remember();
    accept(x, action);
    if (action === 'keep') w.ignored.add(id);
    else {
      const one = row == null ? x : { ...x, rows: [row] };
      const r = applyChoices(w, [one], { [id]: action }, new Set(), opts);
      w.headers = r.headers; w.rows = r.rows;
    }
    settle(redraw);
  }
  function fixMany(choose, say) {
    grid.commit(); if (stale) scan();
    const todo = open.map((x) => [x, choose(x)]).filter((p) => p[1]); if (!todo.length) return;
    remember();
    const before = w.rows.length;
    todo.forEach(([x, a]) => { accept(x, a); if (a === 'keep') w.ignored.add(x.id); });
    const r = applyChoices(w, todo.map((p) => p[0]), Object.fromEntries(todo.map(([x, a]) => [x.id, a])), new Set(), opts);
    w.headers = r.headers; w.rows = r.rows;
    toast(`${say}${before > w.rows.length ? ` ${(before - w.rows.length).toLocaleString()} rows removed.` : ''} You can undo this.`);
    settle(redraw);
  }
  const offers = (x, a) => (x.options.some((o) => o.id === a) ? a : null);
  const fillWith = (first, second) => (x) => (kindOf(x) === 'blank' ? offers(x, first) || offers(x, second) || offers(x, 'keep') : null);

  const show = (i, k) => { const r = w.rows[i]; const v = r.c[k]; return v == null ? '' : r.t[k] || (typeof v === 'number' ? String(v) : v instanceof Date ? v.toISOString().slice(0, 10) : String(v)); };
  const cellIssue = (i, k) => marks.get(i)?.find((x) => x.col === k);
  const grid = createGrid({
    headers: () => w.headers, view: () => view, cell: show, num: (i) => w.rows[i].line,
    rowClass: (i) => { const m = marks.get(i); return !m ? '' : m.some((x) => KIND[kindOf(x)] === 'bad') ? 'row-bad' : 'row-warn'; },
    cellClass: (i, k) => { const x = cellIssue(i, k); return `${x ? `cell-${KIND[kindOf(x)]}` : ''} ${cols[k]?.type === 'number' ? 'num' : ''} ${isBlank(w.rows[i].c[k]) ? 'empty' : ''}`; },
    head: (n) => [h('span', {}, n), h('button', { class: 'icon', title: `Remove column ${n}`, 'aria-label': `Remove column ${n}`, onclick: () => {
      if (w.headers.length < 2) return toast('A sheet needs at least one column.');
      grid.commit(); remember();
      const r = applyChoices(w, [], {}, new Set([n]), opts); w.headers = r.headers; w.rows = r.rows; redraw(); toast(`“${n}” removed. You can undo this.`);
    } }, '✕')],
    edit: (i, k, text) => {
      remember();
      let t = text.trim(); const c = cols[k], n = parseNumber(t);
      if (c?.percent && n != null && !t.includes('%')) t = `${t}%`; // 12 in a % column means 12%
      const row = w.rows[i], rows = w.rows.slice();
      rows[i] = { ...row, c: row.c.with ? row.c.with(k, value(t)) : row.c.map((v, j) => (j === k ? value(t) : v)), t: row.t.map((v, j) => (j === k ? t : v)) };
      w.rows = rows;
      if (rows.length > 6000) { stale = true; clearTimeout(timer); timer = setTimeout(() => { scan(); grid.refresh(); side(); }, 900); } else { scan(); settle(() => { grid.refresh(); side(); }); }
    },
    popup: (i, k) => {
      const x = cellIssue(i, k) ?? marks.get(i)?.find((y) => y.col == null); if (!x) return null;
      const many = x.rows.length > 1, tick = h('input', { type: 'checkbox', checked: !!all.get(x.id), onchange: (e) => all.set(x.id, e.target.checked) });
      return [h('b', {}, titleFor(x)), h('div', { class: 'quick' }, x.options.map((o) => h('button', { onclick: () => fix(x.id, o.id, tick.checked || o.id === 'keep' ? null : i) }, label(x, o)))),
        many ? h('label', {}, tick, ` Do this for all ${x.rows.length.toLocaleString()}`) : h('small', {}, 'Or type the right value.')];
    },
  });
  const value = (t) => (isBlank(t) ? null : t);
  const titleFor = (x) => ({ blank: 'This cell is empty', bad: 'This doesn’t look right', outlier: 'Unusual value. Is it correct?', spelling: 'Same name, written differently', totals: 'This is a total row', duplicates: 'This row is repeated' }[kindOf(x)]);
  const label = (x, o) => {
    if (o.id === 'average') { const v = cols[x.col]?.values?.filter((n) => n != null); if (v?.length) return `Average (${fmt(v.reduce((a, b) => a + b, 0) / v.length, cols[x.col])})`; }
    return { zero: 'Fill with 0', remove: 'Remove row', unknown: '“Unknown”', common: 'Most common' }[o.id] ?? o.label;
  };

  const bar = h('div', { class: 'fixbar' }), list = h('div', { class: 'fixlist' }), pointer = {};
  const jump = (x) => { const n = (pointer[x.id] = ((pointer[x.id] ?? -1) + 1) % x.rows.length); grid.select(x.rows[n], x.col ?? 0); };
  function side() {
    const bad = marks.size, blanks = open.filter((x) => kindOf(x) === 'blank'), cells = blanks.reduce((n, x) => n + x.rows.length, 0), gone = w.start - w.rows.length;
    bar.className = `fixbar ${open.length ? '' : 'clear'}`;
    bar.replaceChildren(...[
      h('div', { class: 'status', 'aria-live': 'polite' }, h('b', {}, open.length ? `${bad.toLocaleString()} ${bad === 1 ? 'row needs' : 'rows need'} a look` : '✅ All clear'), h('small', {}, `${w.rows.length.toLocaleString()} rows kept${gone > 0 ? ` · ${gone.toLocaleString()} removed` : ''}`)),
      open.length ? h('button', { class: 'btn main', onclick: () => fixMany((x) => x.pick, 'Done.') , title: 'Removes copies and total rows, joins spellings, leaves the rest' }, '✨ Fix all for me') : null,
      w.undo.length ? h('button', { class: 'btn ghost', onclick: () => { grid.clear(); w.undo.pop()(); redraw(); } }, '↶ Undo') : null,
      h('button', { class: `btn ${open.length ? 'ghost' : 'main'}`, disabled: !w.rows.length, onclick: () => { grid.commit(); clearTimeout(timer); onDone(w); } }, 'Show my charts →')].filter(Boolean));
    list.replaceChildren(...[
      cells ? h('article', { class: 'issue fill' }, h('h3', {}, cells === 1 ? 'Fill the empty cell' : `Fill all ${cells.toLocaleString()} empty cells`), h('div', { class: 'choices' },
        h('button', { onclick: () => fixMany(fillWith('zero', 'unknown'), 'Filled.'), title: 'Numbers get 0, names get “Unknown”' }, 'With zeros'),
        h('button', { onclick: () => fixMany(fillWith('average', 'common'), 'Filled.'), title: 'Numbers get the average, names get the most common one' }, 'With averages'),
        h('button', { onclick: () => fixMany(fillWith('previous'), 'Filled.') }, 'Same as above'),
        h('button', { onclick: () => fixMany(fillWith('remove'), 'Done.') }, 'Remove rows'),
        h('button', { onclick: () => fixMany(fillWith('keep'), 'Left empty.') }, 'Leave empty'))) : null,
      ...open.map((x) => h('article', { class: `issue ${KIND[kindOf(x)]}` }, h('h3', {}, x.title), h('p', {}, x.why), x.examples?.length ? h('p', { class: 'eg' }, x.examples.join('  ·  ')) : null,
        h('div', { class: 'choices' }, x.options.map((o) => h('button', { onclick: () => fix(x.id, o.id) }, o.label, o.id === x.pick ? h('small', {}, 'suggested') : null))),
        h('button', { class: 'link', onclick: () => jump(x) }, x.rows.length > 1 ? 'Show me the next one' : 'Show me'))),
      open.length ? null : h('div', { class: 'issue done' }, h('div', { class: 'tick' }, '✓'), h('h3', {}, 'Nothing left to fix'), h('p', {}, 'Your charts are ready.')),
    ].filter(Boolean));
  }
  scan();
  const toggle = h('label', { class: 'switch' }, h('input', { type: 'checkbox', onchange: (e) => { only = e.target.checked; grid.clear(); scan(); grid.refresh(); } }), ' Only rows to fix');
  const el = h('div', { class: 'cleaner' }, bar,
    h('div', { class: 'row sheet-tools' }, file.sheets.length > 1 ? h('select', { 'aria-label': 'Sheet', onchange: (e) => onSheet(+e.target.value) }, file.sheets.map((s, i) => h('option', { value: i, selected: i === S.sheet }, `${s.name} (${s.src.rows.length})`))) : null, toggle,
      h('span', { class: 'keys' }, h('i', { class: 'k-bad' }), 'Empty or wrong', h('i', { class: 'k-warn' }), 'Please check')),
    h('div', { class: 'clean-split' }, grid.el, list), h('p', { class: 'fine' }, 'Click any cell to change it. Your original file never changes.'));
  requestAnimationFrame(() => {
    grid.refresh(); side();
    const first = view.findIndex((i) => marks.has(i)); // open where the first coloured row is
    if (first > 8) grid.el.scrollTop = (first - 4) * 34;
  });
  return el;
}
