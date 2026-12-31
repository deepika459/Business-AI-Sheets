// Does the sums and decides which charts are worth showing. No page code in here.

export const COLORS = ['#ea580c', '#c9157a', '#0891b2', '#7c3aed', '#a16207'];
export const OTHER = '#a8a29e';
const DAY = 86400000;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ---- numbers as text ------------------------------------------------------
export function fmt(v, col, short = true) {
  if (v == null || Number.isNaN(v)) return '–';
  if (col?.percent) return `${(v * 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
  const locale = col?.currency === '₹' ? 'en-IN' : 'en-US', a = Math.abs(v);
  const body = short && a >= 10000
    ? a.toLocaleString(locale, { notation: 'compact', maximumFractionDigits: 1 })
    : a.toLocaleString(locale, { maximumFractionDigits: a < 100 && !Number.isInteger(a) ? 2 : 0 });
  return `${v < 0 ? '−' : ''}${col?.currency || ''}${body}`;
}
export const pct = (v) => `${(v * 100).toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) < 0.1 ? 1 : 0 })}%`;

// ---- table helpers --------------------------------------------------------
export const col = (t, name) => {
  const c = t.columns.find((x) => x.name === name) ?? t.columns.find((x) => x.name.toLowerCase() === String(name).toLowerCase());
  if (!c) throw new Error(`There is no column called “${name}”.`);
  return c;
};
const isTime = (c) => c.type === 'date' || c.type === 'period';
const PRIMARY = /revenue|sales|turnover|amount|income|value|total/i;

export function roles(t) {
  const nums = t.columns.filter((c) => c.type === 'number');
  const score = (c) => (PRIMARY.test(c.name) ? 4 : 0) + (c.agg === 'sum' ? 2 : 0) + (c.currency ? 1 : 0);
  const measures = nums.map((c, i) => [c, score(c), i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map((x) => x[0]);
  const dims = t.columns.filter((c) => c.type === 'category' && c.distinct > 1)
    .map((c, i) => [c, (c.distinct <= 12 ? 0 : c.distinct <= 30 ? 1 : 2), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map((x) => x[0]);
  // Long lists of names (customers, items) are still useful as a "top 8".
  const names = t.columns.filter((c) => c.type === 'text' && c.distinct > 1 && Math.max(...c.values.map((v) => v?.length || 0)) <= 60);
  const time = t.columns.find((c) => c.type === 'date') ?? t.columns.find((c) => c.type === 'period' && c.order.length > 1);
  return { measures, dims: [...dims, ...names], time };
}

export function matches(t, filters = []) {
  const tests = filters.map((f) => {
    const c = col(t, f.column), v = c.values;
    if (f.op === 'is') { const want = String(f.value).toLowerCase(); return (i) => v[i] != null && label(c, v[i]).toLowerCase() === want; }
    if (f.op === 'not') { const no = String(f.value).toLowerCase(); return (i) => v[i] != null && label(c, v[i]).toLowerCase() !== no; }
    const lim = c.type === 'date' ? (typeof f.value === 'number' ? f.value : Date.parse(f.value)) : Number(f.value);
    if (!Number.isFinite(lim) || !['date', 'number'].includes(c.type)) throw new Error(`“${c.name}” can’t be compared with “${f.value}”.`);
    return f.op === 'from' ? (i) => v[i] != null && v[i] >= lim : (i) => v[i] != null && v[i] <= lim;
  });
  const out = [];
  for (let i = 0; i < t.n; i++) if (tests.every((ok) => ok(i))) out.push(i);
  return out;
}
const dayLabel = (ms) => { const d = new Date(ms); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const label = (c, v) => (c.type === 'date' ? dayLabel(v) : String(v));

// ---- time buckets ---------------------------------------------------------
const GRAINS = {
  day: { start: (d) => +d, next: (ms) => ms + DAY, name: dayLabel },
  week: { start: (d) => +d - ((d.getUTCDay() + 6) % 7) * DAY, next: (ms) => ms + 7 * DAY, name: (ms) => `Week of ${dayLabel(ms)}` },
  month: { start: (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), next: (ms) => { const d = new Date(ms); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); }, name: (ms) => { const d = new Date(ms); return `${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; } },
  quarter: { start: (d) => Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 1), next: (ms) => { const d = new Date(ms); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 3, 1); }, name: (ms) => { const d = new Date(ms); return `Q${d.getUTCMonth() / 3 + 1} ${d.getUTCFullYear()}`; } },
  year: { start: (d) => Date.UTC(d.getUTCFullYear(), 0, 1), next: (ms) => Date.UTC(new Date(ms).getUTCFullYear() + 1, 0, 1), name: (ms) => String(new Date(ms).getUTCFullYear()) },
};
export function span(c) {
  let lo = Infinity, hi = -Infinity;
  for (const v of c.values) if (v != null) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return { lo, hi };
}
function autoGrain(lo, hi) {
  const days = (hi - lo) / DAY;
  return days <= 45 ? 'day' : days <= 120 ? 'week' : days <= 1900 ? 'month' : 'year';
}

function timeAxis(c, idx, grain) {
  if (c.type === 'period') {
    const has = new Set(idx.map((i) => c.values[i]));
    const labels = c.order.filter((l) => has.has(l));
    const at = new Map(labels.map((l, i) => [l, i]));
    return { labels, slot: (i) => at.get(c.values[i]), partial: false };
  }
  let lo = Infinity, hi = -Infinity;
  for (const i of idx) { const v = c.values[i]; if (v != null) { if (v < lo) lo = v; if (v > hi) hi = v; } }
  if (lo > hi) return { labels: [], slot: () => undefined };
  let g = GRAINS[grain] ? grain : autoGrain(lo, hi);
  // Dates like "Jan 2025" all fall on the 1st: weeks or days would leave false gaps.
  if (!GRAINS[grain] && (g === 'day' || g === 'week') && hi > lo && idx.every((i) => c.values[i] == null || new Date(c.values[i]).getUTCDate() === 1)) g = 'month';
  if (g === 'day' && (hi - lo) / DAY > 400) g = 'month'; // too many points to read
  if (g === 'week' && (hi - lo) / DAY > 1100) g = 'month';
  const G = GRAINS[g], starts = [];
  const end = G.start(new Date(hi));
  for (let s = G.start(new Date(lo)); s <= end; s = G.next(s)) starts.push(s);
  const at = new Map(starts.map((s, i) => [s, i]));
  // The last month may still be running; comparing it would look like a fall.
  const partial = g !== 'day' && !(g === 'month' && idx.every((i) => c.values[i] == null || new Date(c.values[i]).getUTCDate() === 1)) && G.next(end) - DAY - hi > (g === 'week' ? 1 : g === 'month' ? 3 : 20) * DAY;
  return { labels: starts.map(G.name), slot: (i) => (c.values[i] == null ? undefined : at.get(G.start(new Date(c.values[i])))), grain: g, partial };
}

// ---- the calculator -------------------------------------------------------
const cell = () => ({ s: 0, n: 0, lo: Infinity, hi: -Infinity });
const put = (b, v) => { b.s += v; b.n++; if (v < b.lo) b.lo = v; if (v > b.hi) b.hi = v; };
const read = (b, agg) => (agg === 'count' ? b.n : !b.n ? (agg === 'sum' ? 0 : null) : agg === 'sum' ? b.s : agg === 'avg' ? b.s / b.n : agg === 'min' ? b.lo : b.hi);
export const aggWord = { sum: 'Total', avg: 'Average', count: 'Number of rows', min: 'Lowest', max: 'Highest' };

/** Fixed colour for each of a column's biggest names, so filtering never repaints them. */
const colorCache = new WeakMap();
export function colorMap(t, name) {
  if (!colorCache.has(t)) colorCache.set(t, new Map());
  const cache = colorCache.get(t);
  if (!cache.has(name)) {
    const c = col(t, name), m = roles(t).measures.find((x) => x.agg === 'sum'), sums = new Map();
    c.values.forEach((v, i) => { if (v != null) sums.set(v, (sums.get(v) || 0) + (m ? m.values[i] || 0 : 1)); });
    cache.set(name, new Map([...sums].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([v], i) => [String(v), COLORS[i]])));
  }
  return cache.get(name);
}
export const measureColor = (t, m) => (m ? COLORS[Math.max(0, roles(t).measures.findIndex((c) => c.name === m.name)) % 2] : COLORS[0]);

/**
 * q: { chart, measure, agg, groupBy, splitBy, limit, sort, grain, filters }
 * chart: number | line | bar | donut | heatmap | scatter | histogram
 */
export function run(t, q, scope) {
  let idx = scope ?? matches(t);
  if (q.filters?.length) { const ok = new Set(matches(t, q.filters)); idx = idx.filter((i) => ok.has(i)); }
  const m = q.measure ? col(t, q.measure) : null;
  if (m && m.type !== 'number') throw new Error(`“${m.name}” is not a number column.`);
  const agg = !m ? 'count' : q.agg || m.agg;
  const unit = agg === 'count' ? { currency: '', percent: false } : m;
  const what = agg === 'count' ? 'Number of rows' : agg === 'sum' ? m.name : `${aggWord[agg]} ${m.name}`;
  const val = (i) => (agg === 'count' ? 1 : m.values[i]);
  const base = { chart: q.chart, unit, what, agg, count: idx.length, color: measureColor(t, m) };
  if (!idx.length) return { ...base, empty: true };

  const all = cell();
  for (const i of idx) { const v = val(i); if (v != null) put(all, v); }
  const total = read(all, agg);
  if (q.chart === 'number' || (!q.groupBy && !['scatter', 'histogram'].includes(q.chart))) return { ...base, chart: 'number', total };

  if (q.chart === 'scatter') {
    const y = col(t, q.measure2 ?? q.splitBy);
    if (y.type !== 'number') throw new Error(`“${y.name}” is not a number column.`);
    const pts = idx.filter((i) => m.values[i] != null && y.values[i] != null).map((i) => [m.values[i], y.values[i], i]);
    if (pts.length < 3) return { ...base, empty: true };
    const mean = (k) => pts.reduce((a, p) => a + p[k], 0) / pts.length, mx = mean(0), my = mean(1);
    let xy = 0, xx = 0, yy = 0;
    for (const [a, b] of pts) { xy += (a - mx) * (b - my); xx += (a - mx) ** 2; yy += (b - my) ** 2; }
    const step = Math.ceil(pts.length / 600);
    return { ...base, x: m, y, points: pts.filter((_, i) => i % step === 0), sampled: step > 1 ? pts.length : 0, r: xx && yy ? xy / Math.sqrt(xx * yy) : 0, what: `${m.name} and ${y.name}` };
  }

  if (q.chart === 'histogram') {
    const v = idx.map((i) => m.values[i]).filter((x) => x != null).sort((a, b) => a - b);
    if (v.length < 2 || v[0] === v.at(-1)) return { ...base, empty: true };
    const { ticks } = niceScale(v[0], v.at(-1), 8);
    const labels = [], values = ticks.slice(1).map(() => 0), step = ticks[1] - ticks[0];
    ticks.slice(1).forEach((hi, i) => labels.push(`${fmt(ticks[i], m)} – ${fmt(hi, m)}`));
    for (const x of v) values[Math.min(values.length - 1, Math.floor((x - ticks[0]) / step + 1e-9))]++;
    return { ...base, unit: {}, valueUnit: m, what: 'Number of rows', labels, series: [{ name: 'Number of rows', values, color: base.color }], total: v.length, middle: [v[Math.floor(v.length * 0.25)], v[Math.floor(v.length * 0.75)]], group: m.name };
  }

  const g = col(t, q.groupBy);
  const time = isTime(g);
  let labels, slot, extra = {};
  if (time) { const ax = timeAxis(g, idx, q.grain); ({ labels, slot } = ax); extra = { time: true, grain: ax.grain, partial: ax.partial }; }
  else {
    const at = new Map();
    for (const i of idx) { const v = g.values[i]; if (v != null && !at.has(v)) at.set(v, at.size); }
    labels = [...at.keys()].map(String); slot = (i) => at.get(g.values[i]);
  }
  if (!labels.length) return { ...base, empty: true };

  const split = q.splitBy && q.splitBy !== q.groupBy ? col(t, q.splitBy) : null;
  const colors = split ? colorMap(t, split.name) : null;
  const sum = labels.map(cell), parts = new Map();
  for (const i of idx) {
    const k = slot(i), v = val(i);
    if (k === undefined || v == null) continue;
    put(sum[k], v);
    if (split && split.values[i] != null) {
      const name = String(split.values[i]);
      if (!parts.has(name)) parts.set(name, labels.map(cell));
      put(parts.get(name)[k], v);
    }
  }
  const main = sum.map((b) => read(b, agg));
  let order = labels.map((_, i) => i);
  if (!time) order.sort((a, b) => (q.sort === 'asc' ? 1 : -1) * ((main[a] ?? -Infinity) - (main[b] ?? -Infinity)));
  const groups = order.length;

  if (q.chart === 'donut' && !time) {
    if (agg === 'avg' || main.some((v) => v < 0) || !(total > 0)) return run(t, { ...q, chart: 'bar' }, scope); // parts of a whole must add up
    const cm = colorMap(t, g.name);
    const known = order.filter((i) => cm.has(labels[i])), rest = order.filter((i) => !cm.has(labels[i]));
    const items = known.map((i) => ({ label: labels[i], value: main[i], color: cm.get(labels[i]) }));
    if (rest.length) items.push({ label: rest.length === 1 ? labels[rest[0]] : `Other (${rest.length})`, value: rest.reduce((a, i) => a + main[i], 0), color: OTHER, other: rest.length > 1 });
    return { ...base, group: g.name, labels: items.map((x) => x.label), series: [{ name: what, values: items.map((x) => x.value) }], colors: items.map((x) => x.color), others: items.map((x) => !!x.other), total: items.reduce((a, x) => a + x.value, 0), groups };
  }

  const limit = time ? Infinity : Math.min(q.limit || (q.chart === 'heatmap' ? 7 : 8), 30);
  const shown = order.slice(0, limit);
  const out = {
    ...base, ...extra, group: g.name, groups, total, labels: shown.map((i) => labels[i]),
    ascending: q.sort === 'asc', main: shown.map((i) => main[i]), mean: order.reduce((a, i) => a + (main[i] || 0), 0) / groups,
  };
  if (split && q.chart === 'heatmap') {
    const cols = [...parts].map(([name, b]) => ({ name, b, t: b.reduce((a, x) => a + (read(x, agg) || 0), 0) }));
    if (isTime(split)) return { ...base, empty: true };
    cols.sort((a, b) => b.t - a.t);
    // Rows are the split names, columns are the groups.
    return { ...out, split: split.name, moreRows: Math.max(0, cols.length - 7), series: cols.slice(0, 7).map((c) => ({ name: c.name, values: shown.map((i) => (c.b[i].n ? read(c.b[i], agg) : null)) })) };
  }
  if (split) {
    const known = [...colors.keys()].filter((n) => parts.has(n)).slice(0, 4);
    const names = known.length ? known : [...parts.keys()].slice(0, 4);
    return { ...out, split: split.name, moreSeries: parts.size - names.length, chart: time ? 'line' : 'bar', series: names.map((n, i) => ({ name: n, color: colors.get(n) ?? COLORS[i], values: shown.map((k) => read(parts.get(n)[k], agg)) })) };
  }
  return { ...out, chart: time ? (q.chart === 'bar' ? 'column' : 'line') : 'bar', series: [{ name: what, values: out.main, color: base.color }] };
}

export function niceScale(lo, hi, want = 5) {
  if (lo === hi) { hi = hi === 0 ? 1 : hi + Math.abs(hi) * 0.1; lo = Math.min(0, lo); }
  const raw = (hi - lo) / want, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw * 0.999);
  const ticks = [], a = Math.floor(lo / step + 1e-9), b = Math.ceil(hi / step - 1e-9);
  for (let i = a; i <= b; i++) ticks.push(+(i * step).toPrecision(12));
  return { ticks, lo: ticks[0], hi: ticks.at(-1) };
}

// ---- the short highlight on each card --------------------------------------
export function change(r) {
  if (!r.time || r.empty) return null;
  const v = r.main ?? r.series[0].values, end = v.length - (r.partial ? 2 : 1);
  if (end < 1 || v[end] == null || !v[end - 1]) return null;
  const by = (v[end] - v[end - 1]) / Math.abs(v[end - 1]);
  return { by, now: r.labels[end], before: r.labels[end - 1] };
}
export const arrow = (by) => `${by > 0.0005 ? '▲' : by < -0.0005 ? '▼' : '■'} ${pct(Math.abs(by))}`;

export function highlight(r) {
  if (r.empty) return 'No data here';
  if (r.chart === 'number') return `${fmt(r.total, r.unit)} ${r.agg === 'count' ? 'rows' : r.what}`;
  if (r.chart === 'scatter') {
    const a = Math.abs(r.r);
    return a < 0.3 ? 'No clear link' : `${a >= 0.7 ? 'Strong' : 'Some'} link: ${r.r > 0 ? 'they rise together' : 'one rises, the other falls'}`;
  }
  if (r.chart === 'histogram') return `Half are between ${fmt(r.middle[0], r.valueUnit)} and ${fmt(r.middle[1], r.valueUnit)}`;
  if (r.time) {
    const c = change(r);
    if (c) return `${arrow(c.by)} ${c.now} vs ${c.before}`;
    return `${r.labels.length} ${r.grain || 'period'}s`;
  }
  if (r.chart === 'donut') {
    let best = -1;
    r.series[0].values.forEach((v, i) => { if (!r.others[i] && (best < 0 || v > r.series[0].values[best])) best = i; });
    return best < 0 ? r.labels[0] : `${r.labels[best]} makes up ${pct(r.series[0].values[best] / r.total)}`;
  }
  if (r.chart === 'heatmap') {
    let best = null;
    r.series.forEach((s) => s.values.forEach((v, i) => { if (v != null && (!best || v > best.v)) best = { v, at: `${s.name} + ${r.labels[i]}` }; }));
    return best ? `Strongest: ${best.at}` : '';
  }
  return `${r.labels[0]} is ${r.ascending ? 'lowest' : 'highest'}: ${fmt(r.main[0], r.unit)}`;
}

// ---- choosing charts for each page -----------------------------------------
export function buildCards(t, page, fixed = new Set()) {
  const R = roles(t), cards = [];
  const dims = R.dims.filter((d) => !fixed.has(d.name)), M = R.measures.slice(0, 4);
  const [m1, m2] = M;
  const short = dims.filter((d) => d.type === 'category');
  const add = (title, q, wide) => cards.push({ id: `${page}:${title}`, title, q, wide });
  const nm = (m) => (m ? (m.agg === 'avg' ? `Average ${m.name}` : m.name) : 'Number of rows');
  const T = R.time?.name;

  if (page === 'overview') {
    if (T) add(`${nm(m1)} over time`, { chart: 'line', measure: m1?.name, groupBy: T }, true);
    if (dims[0]) add(`${nm(m1)} by ${dims[0].name}`, { chart: 'bar', measure: m1?.name, groupBy: dims[0].name });
    const d = short[1] ?? short[0], whole = M.find((m) => m.agg === 'sum');
    if (d) add(`Share of ${whole ? whole.name : 'rows'} by ${d.name}`, { chart: 'donut', measure: whole?.name, groupBy: d.name });
    if (m2 && dims[0]) add(`${nm(m2)} by ${dims[0].name}`, { chart: 'bar', measure: m2.name, groupBy: dims[0].name });
    if (dims[2] ?? dims[1]) add(`${nm(m1)} by ${(dims[2] ?? dims[1]).name}`, { chart: 'bar', measure: m1?.name, groupBy: (dims[2] ?? dims[1]).name });
    if (!cards.length) M.forEach((m) => add(`Spread of ${m.name}`, { chart: 'histogram', measure: m.name }));
  }
  if (page === 'trends' && T) {
    (M.length ? M : [undefined]).forEach((m, i) => add(`${nm(m)} over time`, { chart: 'line', measure: m?.name, groupBy: T }, !i));
    short.slice(0, 3).forEach((d) => add(`${nm(m1)} over time, by ${d.name}`, { chart: 'line', measure: m1?.name, groupBy: T, splitBy: d.name }, true));
  }
  if (page === 'compare') {
    dims.slice(0, 5).forEach((d) => (M.length ? M.slice(0, 2) : [undefined]).forEach((m) => add(`${nm(m)} by ${d.name}`, { chart: 'bar', measure: m?.name, groupBy: d.name })));
  }
  if (page === 'share') {
    const whole = M.filter((m) => m.agg === 'sum').slice(0, 2);
    short.slice(0, 4).forEach((d) => (whole.length ? whole : [undefined]).forEach((m) => add(`Share of ${m ? m.name : 'rows'} by ${d.name}`, { chart: 'donut', measure: m?.name, groupBy: d.name })));
  }
  if (page === 'patterns') {
    if (short.length > 1) add(`${nm(m1)}: ${short[1].name} and ${short[0].name}`, { chart: 'heatmap', measure: m1?.name, groupBy: short[0].name, splitBy: short[1].name }, true);
    if (short.length > 2) add(`${nm(m1)}: ${short[2].name} and ${short[0].name}`, { chart: 'heatmap', measure: m1?.name, groupBy: short[0].name, splitBy: short[2].name }, true);
    for (let i = 0; i < M.length; i++) for (let k = i + 1; k < M.length && cards.length < 6; k++) add(`Are ${M[i].name} and ${M[k].name} linked?`, { chart: 'scatter', measure: M[i].name, measure2: M[k].name });
    M.slice(0, 3).forEach((m) => add(`Spread of ${m.name}`, { chart: 'histogram', measure: m.name }));
  }
  return cards;
}

export function tiles(t, idx) {
  const R = roles(t);
  const list = (R.measures.length ? R.measures.slice(0, 4) : []).map((m) => ({ title: m.agg === 'avg' ? `Average ${m.name}` : `Total ${m.name}`, q: { chart: 'number', measure: m.name } }));
  if (list.length < 4) list.push({ title: 'Rows of data', q: { chart: 'number' } });
  return list.map((x) => {
    const r = run(t, x.q, idx);
    const tr = R.time && !r.empty ? run(t, { ...x.q, chart: 'line', groupBy: R.time.name }, idx) : null;
    return { ...x, r, change: tr && change(tr), spark: tr && !tr.empty && tr.labels.length > 2 ? tr.main : null };
  });
}

/** The few things worth knowing first, in very few words. */
export function bigHighlights(t, idx, fixed = new Set()) {
  const R = roles(t), m = R.measures[0], out = [], d = R.dims.filter((x) => !fixed.has(x.name))[0];
  const name = m ? (m.agg === 'avg' ? `average ${m.name}` : m.name) : 'rows';
  if (d) {
    const q = { chart: 'bar', measure: m?.name, groupBy: d.name }, r = run(t, q, idx);
    if (!r.empty && r.groups > 1) {
      out.push({ icon: '🏆', small: `Top ${d.name}`, big: r.labels[0], note: `${fmt(r.main[0], r.unit)} ${name}`, q });
      const lq = { ...q, sort: 'asc' }, low = run(t, lq, idx);
      out.push({ icon: '⬇️', small: `Lowest ${d.name}`, big: low.labels[0], note: `${fmt(low.main[0], low.unit)} ${name}`, q: lq });
    }
  }
  if (R.time) {
    const q = { chart: 'line', measure: m?.name, groupBy: R.time.name }, r = run(t, q, idx);
    if (!r.empty && r.labels.length > 1) {
      let b = 0; r.main.forEach((v, i) => { if (v > r.main[b]) b = i; });
      out.push({ icon: '⭐', small: `Best ${r.grain || 'period'}`, big: r.labels[b], note: `${fmt(r.main[b], r.unit)} ${name}`, q });
      const c = change(r);
      if (c) out.push({ icon: c.by >= 0 ? '📈' : '📉', small: `${c.now} vs ${c.before}`, big: arrow(c.by), note: name, q });
    }
  }
  return out;
}

// ---- describing the data for the AI (summary only, not the raw rows) --------
export function profile(t) {
  return {
    rows: t.n,
    columns: t.columns.map((c) => {
      const o = { name: c.name, type: c.type };
      if (c.type === 'number') { const v = c.values.filter((x) => x != null); Object.assign(o, { unit: c.currency || (c.percent ? '%' : ''), usual_math: c.agg, sum: +v.reduce((a, b) => a + b, 0).toPrecision(12), average: +(v.reduce((a, b) => a + b, 0) / v.length).toPrecision(6), min: span(c).lo, max: span(c).hi }); }
      else if (c.type === 'date') { const s = span(c); Object.assign(o, { from: new Date(s.lo).toISOString().slice(0, 10), to: new Date(s.hi).toISOString().slice(0, 10) }); }
      else if (c.type === 'period') o.values = c.order.slice(0, 40);
      else if (c.type === 'category') { const n = new Map(); c.values.forEach((v) => v != null && n.set(v, (n.get(v) || 0) + 1)); o.distinct = n.size; o.values = [...n].sort((a, b) => b[1] - a[1]).slice(0, 30).map((x) => x[0]); }
      else o.distinct = new Set(c.values).size;
      return o;
    }),
  };
}

/** A result as plain rows: used for the "numbers" view and for the AI. */
export function asRows(r) {
  if (r.empty) return { head: ['Result'], rows: [['No data']] };
  if (r.chart === 'number') return { head: ['Measure', 'Value'], rows: [[r.what, fmt(r.total, r.unit, false)]] };
  if (r.chart === 'scatter') return { head: [r.x.name, r.y.name], rows: r.points.map((p) => [fmt(p[0], r.x, false), fmt(p[1], r.y, false)]) };
  const head = [r.group, ...r.series.map((s) => s.name)];
  const rows = r.labels.map((l, i) => [l, ...r.series.map((s) => fmt(s.values[i], r.unit, false))]);
  if (r.chart === 'donut') { head.push('Share'); rows.forEach((x, i) => x.push(pct(r.series[0].values[i] / r.total))); }
  return { head, rows };
}

// ---- built-in answers when Claude isn't connected ---------------------------
export function interpret(t, question, card) {
  const s = ` ${question.toLowerCase().replace(/[^\p{L}\p{N}%.\s-]/gu, ' ').replace(/\s+/g, ' ')} `;
  const R = roles(t), has = (re) => re.test(s);
  const stem = (w) => w.replace(/ies$/, 'y').replace(/s$/, '');
  const words = s.trim().split(' ').map(stem);
  const named = (c) => {
    const n = c.name.toLowerCase();
    if (s.includes(` ${n} `) || s.includes(` ${n}s `)) return 3;
    const parts = n.split(/[^\p{L}\p{N}%]+/u).filter((w) => w.length > 2).map(stem);
    const hit = parts.filter((p) => words.includes(p)).length;
    return parts.length ? hit / parts.length : 0;
  };
  const best = (list) => list.map((c) => [c, named(c)]).filter((x) => x[1] >= 0.5).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  const ms = best(R.measures), ds = best(R.dims), base = card?.q ?? {};
  const filters = [...(base.filters ?? [])];
  for (const c of t.columns) {
    if (c.type !== 'category' && c.type !== 'text' && c.type !== 'period') continue;
    for (const v of new Set(c.values)) {
      if (v == null || String(v).length < 2 || filters.length > 2) continue;
      if (s.includes(` ${String(v).toLowerCase()} `)) filters.push({ column: c.name, op: 'is', value: v });
    }
  }
  // "North vs South" compares names, it doesn't filter to both at once.
  const perCol = {}; filters.forEach((f) => { perCol[f.column] = (perCol[f.column] || 0) + 1; });
  const compared = Object.keys(perCol).find((c) => perCol[c] > 1);
  const used = filters.filter((f) => f.column !== compared);

  const time = has(/ (trend|over time|month|monthly|week|weekly|daily|year|yearly|quarter|quarterly|growth|grow|growing|when|season) /);
  const share = has(/ (share|percent|percentage|%|portion|split|breakdown|proportion|pie) /);
  const low = has(/ (lowest|worst|least|bottom|smallest|weakest|poorest|minimum) /);
  const link = has(/ (affect|relationship|related|link|linked|correlation|impact|depend) /);
  const rank = low || has(/ (top|best|highest|most|biggest|largest|compare|which|who|rank|strongest|vs|versus) /);
  const known = ms.length || ds.length || filters.length || time || share || rank || link || card || has(/ (total|how many|how much|average|count|summary|summarise|summarize|highlight|overview|insight) /);
  if (!known) return null;

  const m = ms[0]?.name ?? base.measure ?? R.measures[0]?.name;
  const agg = has(/ (average|avg|mean) /) ? 'avg' : has(/ (how many|count|number of) /) && !ms.length ? 'count' : ms.length ? undefined : base.agg;
  const num = +(s.match(/ (?:top|bottom|best|worst|first) (\d{1,2}) /)?.[1] ?? 0);
  const grain = has(/ (daily|day) /) ? 'day' : has(/ (weekly|week) /) ? 'week' : has(/ (quarterly|quarter) /) ? 'quarter' : has(/ (yearly|year|annual) /) ? 'year' : undefined;
  const free = R.dims.filter((d) => !used.some((f) => f.column === d.name));
  const dim = compared ?? ds.find((d) => free.includes(d))?.name ?? (free.some((d) => d.name === base.groupBy) ? base.groupBy : free[0]?.name);
  const q = { measure: agg === 'count' ? undefined : m, agg: agg === 'count' ? undefined : agg, filters: used };

  if (link && R.measures.length > 1) return [{ ...q, agg: undefined, chart: 'scatter', measure2: (ms[1] ?? R.measures.find((x) => x.name !== m)).name }];
  if (time && R.time) return [{ ...q, chart: 'line', groupBy: R.time.name, grain, splitBy: compared ?? (ds[0] && free.includes(ds[0]) && ds[0].type === 'category' ? ds[0].name : undefined) }];
  if (time && !ds.length && !rank && !share) return { missing: 'time' };
  if (share && dim) return [{ ...q, chart: 'donut', groupBy: dim }];
  if ((rank || ds.length || compared) && dim) return [{ ...q, chart: 'bar', groupBy: dim, sort: low ? 'asc' : undefined, limit: num || undefined }];
  if (has(/ (total|how many|how much|average|count|sum) /)) return [{ ...q, chart: 'number' }];
  const out = [];
  if (R.time) out.push({ ...q, chart: 'line', groupBy: R.time.name });
  if (dim) out.push({ ...q, chart: 'bar', groupBy: dim });
  return out.length ? out : [{ ...q, chart: 'number' }];
}
export function titleOf(t, q) {
  const m = q.measure && q.agg !== 'count' ? col(t, q.measure) : null, agg = q.agg || m?.agg;
  const w = m ? (agg === 'sum' || q.chart === 'scatter' ? m.name : `${aggWord[agg]} ${m.name}`) : 'Number of rows';
  const only = q.filters?.length ? ` (${q.filters.map((f) => ({ is: '', not: 'not ', from: 'from ', to: 'up to ' }[f.op] + f.value)).join(', ')})` : '';
  if (q.chart === 'scatter') return `${w} and ${q.measure2}${only}`;
  if (q.chart === 'histogram') return `Spread of ${m?.name}${only}`;
  if (!q.groupBy) return w + only;
  return `${w} by ${q.groupBy}${q.splitBy ? ` and ${q.splitBy}` : ''}${only}`;
}
