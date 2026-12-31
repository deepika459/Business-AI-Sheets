import { h, draw, numbersTable, spark, hideTip } from './charts.js';
import { readFile, saveExcel, saveRows } from './files.js';
import { buildTable } from './tables.js';
import { findIssues } from './clean.js';
import { cleanPage, startWork } from './clean-page.js';
import { createPage } from './create-page.js';
import { databasePage } from './database-page.js';
import { roles, matches, run, buildCards, tiles, bigHighlights, highlight, arrow, fmt, span, titleOf, measureColor } from './insights.js';
import { initChat, attach, detach, toggleChat } from './chat.js';

const $ = (id) => document.getElementById(id);
const main = $('main'), nav = $('nav');
const opts = { monthFirst: /^en-(US|PH)$/i.test(navigator.language) };
const S = { file: null, sheet: 0, table: null, idx: [], filters: [], page: 'overview', explore: null, work: [] };
let me = null;

const PAGES = [
  ['overview', '🏠', 'Overview', 'The big picture'], ['trends', '📈', 'Trends', 'How things change over time'],
  ['compare', '📊', 'Compare', 'Who is highest and lowest'], ['share', '🍩', 'Share', 'Who makes up the total'],
  ['patterns', '🧩', 'Patterns', 'What goes together'], ['explore', '🎛️', 'Make a chart', 'Pick what you want to see'],
  ['data', '📋', 'All data', 'Every row, after cleaning'], ['clean', '🧹', 'Fix data', 'Coloured rows need a look. Click a cell to fix it.'],
  ['create', '✏️', 'Create a sheet', 'Type or paste your numbers'], ['database', '🗄️', 'Database', 'Open files from your company'],
];
const ALWAYS = new Set(['overview', 'create', 'database']);

function toast(msg) { const t = $('toast'); t.textContent = msg; t.className = 'show'; clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = ''; }, 6000); }

// ---- adding data -----------------------------------------------------------------
const choose = () => $('picker').click();
async function sample() {
  try { const r = await fetch('sample/example-sales.csv'); if (!r.ok) throw new Error('The example could not be opened.'); await load(new File([await r.blob()], 'example-sales.csv')); } catch (e) { toast(e.message); }
}
let loading = 0;
async function load(file) {
  if (!file) return;
  const turn = ++loading;
  hideTip();
  main.replaceChildren(h('section', { class: 'reading' }, h('div', { class: 'drop-art busy' }, h('i'), h('i'), h('i'), h('i')), h('p', {}, `Reading ${file.name}…`)));
  await new Promise((r) => setTimeout(r, 30));
  try {
    const got = await readFile(file);
    if (turn === loading) useFile(got);
  } catch (e) { if (turn === loading) { console.warn(e.message); go('overview'); toast(e.message); } }
}
/** Every source (upload, own sheet, database) ends up here. */
function useFile(file, ask) {
  loading++;
  S.file = file; S.sheet = file.sheets.map((s, i) => [s.src.rows.length * s.src.headers.length, i]).sort((a, b) => b[0] - a[0])[0][1];
  S.work = []; S.table = null; S.filters = [];
  if (file.made && !findIssues(file.sheets[0].src, opts).length) return showCharts(startWork(file.sheets[0].src), ask);
  S.ask = ask; go('clean');
}
function showCharts(work, ask) {
  let t;
  try { t = buildTable(S.file.sheets[S.sheet].name, work.headers, work.rows, opts); } catch (e) { console.error(e); return toast('This data could not be used. Try keeping more of it.'); }
  if (!t.n || !t.columns.some((c) => ['number', 'category', 'text', 'period', 'date'].includes(c.type))) { toast('There is nothing to chart here yet.'); if (S.page === 'clean') return; return go('clean'); }
  S.work[S.sheet] ??= work;
  S.table = t; S.filters = []; S.explore = null; S.idx = matches(t); S.ask = false;
  $('toast').className = '';
  initChat(S); go('overview'); toggleChat(ask || innerWidth > 1250);
}

// ---- the page frame ---------------------------------------------------------------
function drawNav(page) {
  S.page = page;
  const off = (id) => (ALWAYS.has(id) ? null : id === 'clean' ? (S.file ? null : 'Add your data first') : !S.table ? 'Add your data first' : id === 'trends' && !roles(S.table).time ? 'Needs a date column' : null);
  nav.replaceChildren(...PAGES.flatMap(([id, icon, name]) => {
    const b = h('button', { class: id === page ? 'on' : '', 'aria-current': id === page ? 'page' : null, disabled: !!off(id), title: off(id), onclick: () => go(id) }, h('span', { 'aria-hidden': 'true' }, icon), name);
    return id === 'data' || id === 'create' ? [h('hr'), b] : [b];
  }));
  nav.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function go(page) {
  hideTip(); if (S.table) detach();
  drawNav(page);
  $('chat-open').hidden = !S.table;
  if (!S.table || page === 'clean' || page === 'create') toggleChat(false, true);
  $('file-info').textContent = S.table ? `${S.file.name} · ${S.table.n.toLocaleString()} rows` : S.file?.name ?? '';
  const [, , name, sub] = PAGES.find((p) => p[0] === page);
  const title = h('div', { class: 'title' }, h('h1', {}, name), h('p', {}, page === 'overview' && !S.table ? 'Add your data to see it in charts' : sub));
  if (page === 'overview' && !S.table) main.replaceChildren(title, starter());
  else if (page === 'clean') main.replaceChildren(title, cleanPage({ S, opts, toast, onDone: (w) => showCharts(w, S.ask), onSheet: (i) => { S.sheet = i; go('clean'); } }));
  else if (page === 'create') main.replaceChildren(title, createPage({ toast, onUse: useFile, onSave: saveRows }));
  else if (page === 'database') main.replaceChildren(title, databasePage({ me: () => me, toast, onUse: useFile }));
  else { main.replaceChildren(...[title, page === 'overview' ? addMore() : null, filterBar(), h('div', { id: 'body' })].filter(Boolean)); drawBody(); }
  scrollTo(0, 0);
}
const WAYS = [['✨', 'Try sample data', 'Made-up sales', sample], ['✏️', 'Create a sheet', 'Type or paste', () => go('create')], ['🗄️', 'Database', 'Company files', () => go('database')]];
function starter() {
  return h('div', { class: 'starter' },
    S.file ? h('div', { class: 'resume' }, h('span', {}, `📄 ${S.file.name} is open`), h('button', { class: 'btn main', onclick: () => go('clean') }, 'Carry on fixing →')) : null,
    h('div', { class: 'start-grid' },
      h('button', { class: 'drop', onclick: choose }, h('div', { class: 'drop-art', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')), h('b', {}, 'Drop your file here'), h('span', {}, 'or click to choose'), h('div', { class: 'kinds' }, h('em', {}, 'Excel'), h('em', {}, 'CSV'), h('em', {}, 'PDF'))),
      h('div', { class: 'ways' }, WAYS.map(([i, n, t, fn]) => h('button', { onclick: fn }, h('i', { 'aria-hidden': 'true' }, i), h('div', {}, h('b', {}, n), h('small', {}, t)), h('span', { 'aria-hidden': 'true' }, '→'))))),
    h('p', { class: 'fine' }, '🔒 Files you upload stay on your computer.'));
}
const addMore = () => h('div', { class: 'add-more' }, h('button', { class: 'btn main', onclick: choose }, '⬆ Upload a file'), WAYS.map(([i, n, , fn]) => h('button', { class: 'btn ghost', onclick: fn }, `${i} ${n}`)), h('small', {}, 'Excel, CSV or PDF. You can also drop it here.'));

function filterBar() {
  const R = roles(S.table), bar = h('div', { class: 'filters' });
  const set = (key, list) => { S.filters = S.filters.filter((f) => f.key !== key).concat(list.map((f) => ({ ...f, key }))); apply(); };
  const apply = () => { S.idx = matches(S.table, S.filters); reset.hidden = !S.filters.length; drawBody(); };
  if (R.time?.type === 'date') {
    const { lo, hi } = span(R.time), D = new Date(hi), back = (m) => Date.UTC(D.getUTCFullYear(), D.getUTCMonth() - m + 1, 1);
    const list = [['All dates', null], ...[3, 6, 12].filter((m) => back(m) > lo).map((m) => [`Last ${m} months`, back(m), hi])];
    for (let y = D.getUTCFullYear(), n = 0; y >= new Date(lo).getUTCFullYear() && n < 6; y--, n++) if (new Date(lo).getUTCFullYear() !== D.getUTCFullYear()) list.push([String(y), Date.UTC(y, 0, 1), Date.UTC(y, 11, 31)]);
    if (list.length > 1) bar.append(h('select', { 'aria-label': 'Dates', onchange: (e) => { const x = list[e.target.value]; set('dates', x[1] == null ? [] : [{ column: R.time.name, op: 'from', value: x[1], label: x[0] }, { column: R.time.name, op: 'to', value: x[2], label: '' }]); } },
      list.map((x, i) => h('option', { value: i, selected: S.filters.some((f) => f.key === 'dates' && f.label === x[0]) }, x[0]))));
  }
  for (const d of R.dims.filter((c) => c.type === 'category' && c.distinct <= 60).slice(0, 4)) {
    const vals = [...new Set(d.values.filter((v) => v != null))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), now = S.filters.find((f) => f.key === d.name);
    bar.append(h('select', { 'aria-label': d.name, onchange: (e) => set(d.name, e.target.value === '' ? [] : [{ column: d.name, op: 'is', value: vals[e.target.value], label: vals[e.target.value] }]) },
      h('option', { value: '' }, `${d.name}: all`), vals.map((v, i) => h('option', { value: i, selected: now?.value === v }, v))));
  }
  const reset = h('button', { class: 'link', hidden: !S.filters.length, onclick: () => { S.filters = []; S.idx = matches(S.table); bar.replaceWith(filterBar()); drawBody(); } }, 'Clear filters');
  if (bar.children.length) bar.prepend(h('span', {}, 'Show'));
  bar.append(reset);
  return bar;
}

function chartCard(c) {
  const box = h('div', { class: 'plot' });
  let r;
  try { r = run(S.table, c.q, S.idx); } catch (e) { r = { empty: true }; console.error(e); }
  const el = h('article', { class: `card ${c.wide ? 'wide' : ''}` });
  const pickCard = (focus) => { attach(c, focus); el.classList.add('picked'); };
  let flip = false;
  const numbers = h('button', { class: 'link', onclick: (e) => {
    e.stopPropagation(); flip = !flip; numbers.textContent = flip ? 'Chart' : 'Numbers'; box.style.display = flip ? 'none' : '';
    if (flip) box.after(numbersTable(r)); else box.nextElementSibling?.remove();
  } }, 'Numbers');
  const more = [r.time && r.partial && `${r.labels.at(-1)} is not finished yet`, r.groups > r.labels?.length && r.chart === 'bar' && `Showing ${r.labels.length} of ${r.groups}`, r.moreSeries > 0 && `Showing the biggest ${r.series.length} of ${r.series.length + r.moreSeries}`, r.sampled && 'Showing a sample of rows'].filter(Boolean).join(' · ');
  el.addEventListener('click', (e) => { if (!e.target.closest('button, .scroll, a')) pickCard(); });
  el.append(h('header', {}, h('div', {}, h('h3', {}, c.title), h('span', { class: 'chip' }, highlight(r))), h('div', { class: 'tools' }, r.empty ? null : numbers, h('button', { class: 'btn soft', 'aria-label': `Ask AI about ${c.title}`, onclick: (e) => { e.stopPropagation(); pickCard(); } }, '💬 Ask'))), box, more ? h('footer', {}, more) : '');
  draw(box, r, { pick: r.time || r.chart === 'histogram' ? null : pickCard, tall: c.wide });
  return el;
}

function drawBody() {
  hideTip();
  const body = $('body'); if (!body) return;
  const fixed = new Set(S.filters.filter((f) => f.op === 'is').map((f) => f.column)), t = S.table;
  if (!S.idx.length) return body.replaceChildren(h('p', { class: 'none' }, 'Nothing matches these filters.'));
  if (S.page === 'explore') return explore(body);
  if (S.page === 'data') return dataPage(body);
  const cards = buildCards(t, S.page, fixed).map(chartCard), parts = [];
  if (S.page === 'overview') {
    const hl = bigHighlights(t, S.idx, fixed);
    if (hl.length) parts.push(h('div', { class: 'highlights' }, hl.map((x) => h('button', { onclick: () => attach({ title: `${x.small}: ${x.big}`, q: x.q }) }, h('i', { 'aria-hidden': 'true' }, x.icon), h('small', {}, x.small), h('b', { title: x.big }, x.big), h('span', {}, x.note)))));
    parts.push(h('div', { class: 'tiles' }, tiles(t, S.idx).map((x) => h('button', { class: 'tile', onclick: () => attach({ title: x.title, q: x.q }) }, h('small', {}, x.title), h('b', {}, fmt(x.r.total, x.r.unit)),
      h('div', {}, x.change ? h('span', {}, arrow(x.change.by), h('em', {}, ` ${x.change.now}`)) : h('span'), x.spark ? spark(x.spark, measureColor(t, x.q.measure ? { name: x.q.measure } : null)) : null)))));
  }
  parts.push(cards.length ? h('div', { class: 'grid' }, cards) : h('p', { class: 'none' }, 'This page needs more kinds of data than your file has.'));
  if (S.page === 'overview' && t.notes.length) parts.push(h('p', { class: 'fine' }, t.notes.join(' ')));
  body.replaceChildren(...parts);
}

const KINDS = [['bar', '📊', 'Bars'], ['line', '📈', 'Line'], ['donut', '🍩', 'Donut'], ['heatmap', '🟪', 'Heat map'], ['scatter', '✨', 'Dots'], ['histogram', '📶', 'Spread']];
function explore(body) {
  const t = S.table, R = roles(t), groups = [...R.dims, ...(R.time ? [R.time] : [])], cats = R.dims.filter((d) => d.type === 'category');
  const q = (S.explore ??= { chart: R.dims.length ? 'bar' : R.time ? 'line' : 'histogram', measure: R.measures[0]?.name, groupBy: (R.dims[0] ?? R.time)?.name });
  const can = { bar: R.dims.length, line: R.time, donut: R.dims.length, heatmap: cats.length > 1, scatter: R.measures.length > 1, histogram: R.measures.length };
  const redo = (x) => { Object.assign(q, x); explore(body); };
  const pick = (name, list, value, on) => h('label', {}, name, h('select', { onchange: (e) => on(e.target.value || undefined) }, list.map(([v, l]) => h('option', { value: v, selected: v === (value ?? '') }, l))));
  const nums = R.measures.map((m) => [m.name, m.name]), form = h('div', { class: 'builder' });
  form.append(h('div', { class: 'kinds-row' }, KINDS.map(([k, i, n]) => h('button', { class: q.chart === k ? 'on' : '', disabled: !can[k], 'aria-pressed': String(q.chart === k), onclick: () => {
    const x = { chart: k, splitBy: undefined, sort: undefined };
    if (k === 'line') x.groupBy = R.time.name; else if (groups.length && (!q.groupBy || q.groupBy === R.time?.name)) x.groupBy = R.dims[0]?.name;
    if (k === 'heatmap') { x.groupBy = cats[0].name; x.splitBy = cats[1].name; }
    if (k === 'scatter' || k === 'histogram') { x.measure = q.measure ?? R.measures[0].name; x.agg = undefined; x.measure2 = R.measures.find((m) => m.name !== x.measure)?.name; }
    redo(x);
  } }, h('span', { 'aria-hidden': 'true' }, i), n))));
  const row = h('div', { class: 'row' });
  const plain = q.chart === 'scatter' || q.chart === 'histogram';
  row.append(pick('Show', plain ? nums : [...nums, ['', 'Number of rows']], q.measure, (v) => redo({ measure: v, agg: undefined })));
  if (q.chart === 'scatter') row.append(pick('With', nums, q.measure2, (v) => redo({ measure2: v })));
  if (!plain && q.measure && q.chart !== 'donut') row.append(pick('As', [['', 'Automatic'], ['sum', 'Total'], ['avg', 'Average'], ['max', 'Highest'], ['min', 'Lowest']], q.agg, (v) => redo({ agg: v })));
  if (q.chart === 'line') row.append(pick('Each', [['', 'Automatic'], ...(R.time.type === 'date' ? ['day', 'week', 'month', 'quarter', 'year'].map((g) => [g, g[0].toUpperCase() + g.slice(1)]) : [])], q.grain, (v) => redo({ grain: v })));
  else if (!plain) row.append(pick('For each', (q.chart === 'heatmap' ? cats : R.dims).map((d) => [d.name, d.name]), q.groupBy, (v) => redo({ groupBy: v })));
  if (['bar', 'line', 'heatmap'].includes(q.chart)) row.append(pick('Split by', [...(q.chart === 'heatmap' ? [] : [['', 'Nothing']]), ...cats.filter((d) => d.name !== q.groupBy).map((d) => [d.name, d.name])], q.splitBy, (v) => redo({ splitBy: v })));
  if (q.chart === 'bar') row.append(pick('Order', [['', 'Highest first'], ['asc', 'Lowest first']], q.sort, (v) => redo({ sort: v })));
  if (q.chart === 'heatmap' && q.splitBy === q.groupBy) q.splitBy = cats.find((d) => d.name !== q.groupBy)?.name;
  form.append(row);
  const clean = Object.fromEntries(Object.entries(q).filter(([k, v]) => v != null && !(plain && k === 'groupBy')));
  let title; try { title = titleOf(t, clean); } catch { title = 'Your chart'; }
  body.replaceChildren(form, h('div', { class: 'grid' }, chartCard({ title, q: clean, wide: true })));
}

function dataPage(body) {
  const t = S.table; let page = 0, find = '';
  const show = (c, i) => { const v = c.values[i]; return v == null ? '–' : c.type === 'number' ? fmt(v, c, false) : c.type === 'date' ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : String(v); };
  const area = h('div');
  const paint = () => {
    const f = find.toLowerCase(), list = f ? S.idx.filter((i) => t.columns.some((c) => show(c, i).toLowerCase().includes(f))) : S.idx, pages = Math.max(1, Math.ceil(list.length / 50));
    page = Math.min(page, pages - 1);
    area.replaceChildren(h('div', { class: 'scroll tall' }, h('table', {}, h('thead', {}, h('tr', {}, t.columns.map((c) => h('th', { class: c.type === 'number' ? 'num' : '' }, c.name)))), h('tbody', {}, list.slice(page * 50, page * 50 + 50).map((i) => h('tr', {}, t.columns.map((c) => h('td', { class: c.type === 'number' ? 'num' : '' }, show(c, i)))))))),
      h('div', { class: 'row pager' }, h('button', { class: 'btn ghost', disabled: !page, onclick: () => { page--; paint(); } }, '←'), h('span', {}, `Page ${page + 1} of ${pages} · ${list.length.toLocaleString()} rows`), h('button', { class: 'btn ghost', disabled: page >= pages - 1, onclick: () => { page++; paint(); } }, '→')));
  };
  body.replaceChildren(h('div', { class: 'row' }, h('input', { type: 'search', placeholder: 'Find in data…', 'aria-label': 'Find in data', oninput: (e) => { find = e.target.value; page = 0; paint(); } }), h('button', { class: 'btn ghost', onclick: () => saveExcel(t, S.file.name) }, '⬇ Save clean Excel file')), area);
  paint();
}

// ---- wiring ------------------------------------------------------------------------
$('picker').addEventListener('change', (e) => { load(e.target.files[0]); e.target.value = ''; });
$('home').addEventListener('click', () => go('overview'));
$('chat-open').addEventListener('click', () => toggleChat($('chat').hidden));
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('dragging'); load(e.dataTransfer.files[0]); });

// ---- the person's card at the top right ----
const card = $('me-card'), meBtn = $('me');
const showMe = (on) => { card.hidden = !on; meBtn.setAttribute('aria-expanded', String(on)); };
meBtn.addEventListener('click', () => showMe(card.hidden));
addEventListener('pointerdown', (e) => { if (!e.target.closest('#me-card, #me')) showMe(false); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !card.hidden) { showMe(false); meBtn.focus(); } });
fetch('/api/me').then((r) => r.json()).then((u) => {
  me = u;
  const face = () => h('span', { class: 'face', 'aria-hidden': 'true' }, [...u.name][0].toUpperCase());
  meBtn.replaceChildren(face(), u.name); meBtn.hidden = false;
  card.replaceChildren(h('div', { class: 'me-top' }, face(), h('b', {}, u.name)), h('dl', {}, h('dt', {}, 'Organization'), h('dd', {}, u.organization), h('dt', {}, 'Last active'), h('dd', { class: 'active-now' }, h('span', { class: 'live' }), 'Active'), h('dt', {}, 'Access level'), h('dd', {}, u.role === 'manager' ? 'Manager' : 'Team member')));
}).catch(() => {});
go('overview');
