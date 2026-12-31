// Draws charts as SVG. Text from files is always inserted as plain text, never as HTML.
import { fmt, pct, niceScale, asRows, OTHER } from './insights.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, text) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
};
export const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((x) => x != null && x !== false));
  return e;
};

const ruler = document.createElement('canvas').getContext('2d');
const wide = (t, px = 12) => { ruler.font = `${px}px "Segoe UI", system-ui, sans-serif`; return ruler.measureText(t).width; };
const cut = (t, max, px = 12) => {
  t = String(t);
  if (wide(t, px) <= max) return t;
  while (t.length > 1 && wide(`${t}…`, px) > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
};

// ---- tooltip ----
let tip;
function showTip(x, y, title, rows) {
  tip ??= document.body.appendChild(h('div', { class: 'tip', role: 'status' }));
  tip.replaceChildren(h('div', { class: 'tip-title' }, title), ...rows.map((r) => h('div', { class: 'tip-row' }, h('i', { style: `background:${r.color || 'transparent'}` }), h('b', {}, r.value), h('span', {}, r.name))));
  tip.style.display = 'block';
  const b = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(innerWidth - b.width - 8, x + 14))}px`;
  tip.style.top = `${y - b.height - 12 < 8 ? y + 16 : y - b.height - 12}px`;
}
export const hideTip = () => { if (tip) tip.style.display = 'none'; };
addEventListener('scroll', hideTip, true);

function hot(el, title, rows, onPick) {
  const at = (e) => showTip(e.clientX, e.clientY, title, rows);
  el.addEventListener('pointermove', at);
  el.addEventListener('pointerleave', hideTip);
  el.setAttribute('tabindex', '0');
  el.setAttribute('role', onPick ? 'button' : 'img');
  el.setAttribute('aria-label', `${title}: ${rows.map((r) => `${r.name} ${r.value}`).join(', ')}`);
  el.addEventListener('focus', () => { const b = el.getBoundingClientRect(); showTip(b.x + b.width / 2, b.y, title, rows); });
  el.addEventListener('blur', hideTip);
  if (onPick) {
    const go = (e) => { e.stopPropagation(); hideTip(); onPick(title); };
    el.addEventListener('click', go);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e); } });
  }
}

const legend = (items, line) => h('div', { class: 'legend' }, items.map((x) => h('span', { title: x.name }, h('i', { class: line ? 'key-line' : 'key-box', style: `background:${x.color}` }), x.name)));

// Bar with rounded end only at the value side.
const barPath = (x, y, w, t, neg) => {
  const r = Math.min(4, w, t / 2);
  return neg
    ? `M${x + w},${y}H${x + r}Q${x},${y} ${x},${y + r}V${y + t - r}Q${x},${y + t} ${x + r},${y + t}H${x + w}Z`
    : `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + t - r}Q${x + w},${y + t} ${x + w - r},${y + t}H${x}Z`;
};
const colPath = (x, y, w, t, neg) => {
  const r = Math.min(4, t, w / 2);
  return neg
    ? `M${x},${y}V${y + t - r}Q${x},${y + t} ${x + r},${y + t}H${x + w - r}Q${x + w},${y + t} ${x + w},${y + t - r}V${y}Z`
    : `M${x},${y + t}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + t}Z`;
};
const svgBox = (W, H, name) => s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'group', 'aria-label': name });
const shortTick = (l) => l.replace(/^Week of /, '').replace(/ (?:19|20)(\d\d)$/, " '$1");

function bars(r, W, pick) {
  const multi = r.series.length > 1, vals = r.series.flatMap((x) => x.values).filter((v) => v != null);
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
  const left = Math.min(W * 0.36, Math.max(...r.labels.map((l) => wide(l))) + 12);
  const right = multi ? 12 : Math.max(...r.main.map((v) => wide(fmt(v, r.unit)))) + 12;
  const thick = multi ? 10 : 18, band = multi ? r.series.length * (thick + 2) + 14 : 32;
  const H = r.labels.length * band + 6, svg = svgBox(W, H, r.what);
  const negPad = lo < 0 && !multi ? right : 0;
  const x = (v) => left + negPad + ((v - lo) / (hi - lo || 1)) * (W - left - right - negPad);
  svg.append(s('line', { x1: x(0), x2: x(0), y1: 0, y2: H, class: 'axis' }));
  r.labels.forEach((l, i) => {
    const y0 = i * band + 6;
    const g = s('g', { class: 'mark' });
    g.append(s('rect', { x: 0, y: y0 - 4, width: W, height: band - 2, class: 'hit' }));
    g.append(s('text', { x: left - 8, y: y0 + (band - 12) / 2 + 4, 'text-anchor': 'end', class: 'label' }, cut(l, left - 12)));
    r.series.forEach((ser, k) => {
      const v = ser.values[i];
      if (v == null) return;
      const a = Math.min(x(0), x(v)), w = Math.max(v ? 1.5 : 0, Math.abs(x(v) - x(0)));
      if (w) g.append(s('path', { d: barPath(a, y0 + k * (thick + 2), w, thick, v < 0), fill: ser.color }));
      if (!multi) g.append(s('text', { x: v < 0 ? a - 6 : a + w + 6, y: y0 + thick / 2 + 4, 'text-anchor': v < 0 ? 'end' : 'start', class: 'value' }, fmt(v, r.unit)));
    });
    const rows = r.series.map((ser) => ({ name: multi ? ser.name : r.what, value: fmt(ser.values[i], r.unit, false), color: ser.color }));
    if (!multi && r.agg !== 'avg' && lo >= 0 && r.total) rows.push({ name: 'of everything', value: pct(r.main[i] / r.total) });
    hot(g, l, rows, pick);
    svg.append(g);
  });
  return multi ? [legend(r.series), svg] : [svg];
}

function plotFrame(svg, r, W, H, box, sc, unit) {
  const y = (v) => box.t + (1 - (v - sc.lo) / (sc.hi - sc.lo)) * (H - box.t - box.b);
  for (const t of sc.ticks) {
    svg.append(s('line', { x1: box.l, x2: W - box.r, y1: y(t), y2: y(t), class: t === 0 ? 'axis' : 'grid' }));
    svg.append(s('text', { x: box.l - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'tick' }, fmt(t, unit)));
  }
  return y;
}
function xTicks(svg, labels, x, W, H, box) {
  const names = labels.map(shortTick), room = Math.max(...names.map((n) => wide(n, 11))) + 14;
  const step = Math.max(1, Math.ceil((labels.length * room) / (W - box.l - box.r)));
  names.forEach((n, i) => { if (i % step === 0) svg.append(s('text', { x: x(i), y: H - 8, 'text-anchor': 'middle', class: 'tick' }, n)); });
}

function lines(r, W, tall) {
  const H = tall ? 300 : 240, multi = r.series.length > 1;
  const vals = r.series.flatMap((x) => x.values).filter((v) => v != null);
  const sc = niceScale(Math.min(0, ...vals), Math.max(...vals, 0), 4);
  const box = { l: Math.max(...sc.ticks.map((t) => wide(fmt(t, r.unit), 11))) + 14, r: 22, t: 24, b: 28 };
  const svg = svgBox(W, H, r.what), y = plotFrame(svg, r, W, H, box, sc, r.unit);
  const n = r.labels.length, x = (i) => (n === 1 ? (box.l + W - box.r) / 2 : box.l + 8 + (i / (n - 1)) * (W - box.l - box.r - 16));
  xTicks(svg, r.labels, x, W, H, box);
  for (const ser of r.series) {
    let d = '', pen = false;
    ser.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i)},${y(v)}`; pen = true; });
    if (!multi && !ser.values.includes(null) && n > 1) svg.append(s('path', { d: `${d}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z`, fill: ser.color, opacity: 0.1 }));
    svg.append(s('path', { d, fill: 'none', stroke: ser.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    // Dots only where they matter: the peak on one line, or a value standing alone.
    ser.values.forEach((v, i) => {
      if (v == null) return;
      const alone = ser.values[i - 1] == null && ser.values[i + 1] == null;
      if (alone) svg.append(s('circle', { cx: x(i), cy: y(v), r: 4, fill: ser.color, class: 'ring' }));
    });
    if (!multi && n > 1) {
      let b = -1; ser.values.forEach((v, i) => { if (v != null && (b < 0 || v > ser.values[b])) b = i; });
      if (b >= 0) {
        const t = fmt(ser.values[b], r.unit), half = wide(t) / 2;
        svg.append(s('circle', { cx: x(b), cy: y(ser.values[b]), r: 5, fill: ser.color, class: 'ring' }));
        svg.append(s('text', { x: Math.max(box.l + half, Math.min(W - half - 2, x(b))), y: y(ser.values[b]) - 11, 'text-anchor': 'middle', class: 'value' }, t));
      }
    }
  }
  const hair = s('line', { y1: box.t, y2: H - box.b, class: 'hair', visibility: 'hidden' });
  const dots = r.series.map((ser) => s('circle', { r: 5, fill: ser.color, class: 'ring', visibility: 'hidden' }));
  const pad = s('rect', { x: box.l, y: 0, width: W - box.l - box.r + 10, height: H, class: 'hit', tabindex: 0, role: 'img', 'aria-label': `${r.what}. Use the left and right arrow keys to read each point.` });
  let cur = n - 1;
  const show = (i, cx, cy) => {
    cur = i;
    hair.setAttribute('x1', x(i)); hair.setAttribute('x2', x(i)); hair.setAttribute('visibility', 'visible');
    dots.forEach((c, k) => { const v = r.series[k].values[i]; c.setAttribute('visibility', v == null ? 'hidden' : 'visible'); if (v != null) { c.setAttribute('cx', x(i)); c.setAttribute('cy', y(v)); } });
    showTip(cx, cy, r.labels[i] + (r.partial && i === n - 1 ? ' (not finished)' : ''), r.series.map((ser) => ({ name: multi ? ser.name : r.what, value: fmt(ser.values[i], r.unit, false), color: ser.color })));
  };
  const hide = () => { hideTip(); hair.setAttribute('visibility', 'hidden'); dots.forEach((c) => c.setAttribute('visibility', 'hidden')); };
  const fromKey = () => { const b = svg.getBoundingClientRect(); show(cur, b.x + x(cur), b.y + 40); };
  pad.addEventListener('pointermove', (e) => {
    const px = e.clientX - svg.getBoundingClientRect().x;
    show(n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((px - box.l - 8) / (W - box.l - box.r - 16)) * (n - 1)))), e.clientX, e.clientY);
  });
  pad.addEventListener('pointerleave', hide); pad.addEventListener('blur', hide); pad.addEventListener('focus', fromKey);
  pad.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault(); cur = Math.max(0, Math.min(n - 1, cur + (e.key === 'ArrowLeft' ? -1 : 1))); fromKey();
  });
  svg.append(hair, ...dots, pad);
  return multi ? [legend(r.series, true), svg] : [svg];
}

function columns(r, W, pick) {
  const H = 240, v = r.series[0].values, sc = niceScale(Math.min(0, ...v), Math.max(0, ...v), 4);
  const box = { l: Math.max(...sc.ticks.map((t) => wide(fmt(t, r.unit), 11))) + 14, r: 8, t: 22, b: 28 };
  const svg = svgBox(W, H, r.what), y = plotFrame(svg, r, W, H, box, sc, r.unit);
  const slot = (W - box.l - box.r) / v.length, bw = Math.min(r.chart === 'histogram' ? 48 : 24, Math.max(1, slot - 2)), x = (i) => box.l + slot * (i + 0.5);
  xTicks(svg, r.chart === 'histogram' ? r.labels.map((l) => l.split(' – ')[0]) : r.labels, x, W, H, box);
  const top = v.indexOf(Math.max(...v));
  v.forEach((val, i) => {
    const g = s('g', { class: 'mark' }), a = Math.min(y(0), y(val)), t = Math.abs(y(val) - y(0));
    g.append(s('rect', { x: x(i) - slot / 2, y: box.t, width: slot, height: H - box.t - box.b, class: 'hit' }));
    if (t) g.append(s('path', { d: colPath(x(i) - bw / 2, a, bw, t, val < 0), fill: r.series[0].color }));
    if (i === top) g.append(s('text', { x: x(i), y: a - 6, 'text-anchor': 'middle', class: 'value' }, fmt(val, r.unit)));
    hot(g, r.labels[i], [{ name: r.what, value: fmt(val, r.unit, false), color: r.series[0].color }], pick);
    svg.append(g);
  });
  return [svg];
}

function donut(r, W, pick) {
  const S = Math.min(200, W), R = S / 2 - 4, ri = R * 0.64, c = S / 2, v = r.series[0].values;
  const svg = svgBox(S, S, r.what);
  let a = -Math.PI / 2;
  const at = (ang, rad) => `${c + rad * Math.cos(ang)},${c + rad * Math.sin(ang)}`;
  v.forEach((val, i) => {
    if (!val) return;
    const da = (val / r.total) * Math.PI * 2, b = a + Math.min(da, Math.PI * 2 - 0.0001), big = da > Math.PI ? 1 : 0;
    const p = s('path', { d: `M${at(a, R)}A${R},${R} 0 ${big} 1 ${at(b, R)}L${at(b, ri)}A${ri},${ri} 0 ${big} 0 ${at(a, ri)}Z`, fill: r.colors[i], class: 'mark slice' });
    hot(p, r.labels[i], [{ name: r.what, value: fmt(val, r.unit, false), color: r.colors[i] }, { name: 'share', value: pct(val / r.total) }], r.others[i] ? null : pick);
    svg.append(p); a += da;
  });
  svg.append(s('text', { x: c, y: c + 2, 'text-anchor': 'middle', class: 'hole' }, fmt(r.total, r.unit)));
  svg.append(s('text', { x: c, y: c + 20, 'text-anchor': 'middle', class: 'tick' }, cut(r.what, ri * 1.6, 11)));
  const list = h('div', { class: 'shares' }, r.labels.map((l, i) => h('div', { title: l }, h('i', { class: 'key-box', style: `background:${r.colors[i]}` }), h('span', {}, l), h('b', {}, pct(v[i] / r.total)))));
  return [h('div', { class: 'donut' }, svg, list)];
}

const RAMP = ['#fdeaf4', '#fbcfe5', '#f5a3cc', '#ea6fae', '#d63f91', '#b01369', '#820b4d'];
function heat(r, W) {
  const vals = r.series.flatMap((x) => x.values).filter((v) => v != null), lo = Math.min(...vals), hi = Math.max(...vals);
  const left = Math.min(W * 0.26, Math.max(...r.series.map((x) => wide(x.name))) + 12), cw = (W - left) / r.labels.length, ch = 38, H = r.series.length * ch + 28;
  const svg = svgBox(W, H, r.what), step = (v) => (hi === lo ? 3 : Math.min(6, Math.floor(((v - lo) / (hi - lo)) * 7)));
  r.labels.forEach((l, i) => svg.append(s('text', { x: left + cw * (i + 0.5), y: H - 8, 'text-anchor': 'middle', class: 'tick' }, cut(l, cw - 6, 11))));
  r.series.forEach((ser, k) => {
    svg.append(s('text', { x: left - 8, y: k * ch + ch / 2 + 4, 'text-anchor': 'end', class: 'label' }, cut(ser.name, left - 12)));
    ser.values.forEach((v, i) => {
      const g = s('g', { class: 'mark' }), t = fmt(v, r.unit);
      g.append(s('rect', { x: left + cw * i + 1, y: k * ch + 1, width: cw - 2, height: ch - 2, rx: 4, fill: v == null ? '#f5f5f4' : RAMP[step(v)] }));
      if (v != null && wide(t) < cw - 12) g.append(s('text', { x: left + cw * (i + 0.5), y: k * ch + ch / 2 + 4, 'text-anchor': 'middle', style: `fill:${step(v) >= 4 ? '#fff' : '#1c1917'};font-size:12px` }, t));
      hot(g, `${ser.name} + ${r.labels[i]}`, [{ name: r.what, value: v == null ? 'No data' : fmt(v, r.unit, false), color: v == null ? OTHER : RAMP[step(v)] }]);
      svg.append(g);
    });
  });
  const scale = h('div', { class: 'scale' }, `Low ${fmt(lo, r.unit)}`, h('span', {}, RAMP.map((c) => h('i', { style: `background:${c}` }))), `High ${fmt(hi, r.unit)}`);
  return [scale, svg];
}

function scatter(r, W) {
  const H = 270, xs = r.points.map((p) => p[0]), ys = r.points.map((p) => p[1]);
  const sx = niceScale(Math.min(...xs), Math.max(...xs), Math.max(2, Math.floor(W / 110))), sy = niceScale(Math.min(...ys), Math.max(...ys), 4);
  const box = { l: Math.max(...sy.ticks.map((t) => wide(fmt(t, r.y), 11))) + 14, r: 20, t: 24, b: 44 };
  const svg = svgBox(W, H, r.what), y = plotFrame(svg, r, W, H, box, sy, r.y), x = (v) => box.l + ((v - sx.lo) / (sx.hi - sx.lo)) * (W - box.l - box.r);
  sx.ticks.forEach((t) => svg.append(s('text', { x: x(t), y: H - 26, 'text-anchor': 'middle', class: 'tick' }, fmt(t, r.x))));
  svg.append(s('text', { x: (box.l + W - box.r) / 2, y: H - 6, 'text-anchor': 'middle', class: 'label' }, `${r.x.name} →`), s('text', { x: 2, y: 12, class: 'label' }, `↑ ${r.y.name}`));
  const pts = r.points.map((p) => [x(p[0]), y(p[1]), p]);
  for (const [px, py] of pts) svg.append(s('circle', { cx: px, cy: py, r: 4, fill: r.color, 'fill-opacity': 0.55, class: 'ring thin' }));
  const mark = s('circle', { r: 7, fill: r.color, class: 'ring', visibility: 'hidden' }), pad = s('rect', { x: 0, y: 0, width: W, height: H, class: 'hit' });
  pad.addEventListener('pointermove', (e) => {
    const b = svg.getBoundingClientRect(), mx = e.clientX - b.x, my = e.clientY - b.y;
    let best = pts[0], d = Infinity;
    for (const p of pts) { const q = (p[0] - mx) ** 2 + (p[1] - my) ** 2; if (q < d) { d = q; best = p; } }
    mark.setAttribute('cx', best[0]); mark.setAttribute('cy', best[1]); mark.setAttribute('visibility', 'visible');
    showTip(e.clientX, e.clientY, 'One row', [{ name: r.x.name, value: fmt(best[2][0], r.x, false), color: r.color }, { name: r.y.name, value: fmt(best[2][1], r.y, false), color: r.color }]);
  });
  pad.addEventListener('pointerleave', () => { hideTip(); mark.setAttribute('visibility', 'hidden'); });
  svg.append(mark, pad);
  return [svg];
}

export function spark(values, color, W = 96, H = 30) {
  const v = values.map((x) => x ?? 0), lo = Math.min(...v), hi = Math.max(...v), svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, 'aria-hidden': 'true' });
  const x = (i) => 4 + (i / (v.length - 1)) * (W - 8), y = (n) => H - 5 - ((n - lo) / (hi - lo || 1)) * (H - 10);
  svg.append(s('polyline', { points: v.map((n, i) => `${x(i)},${y(n)}`).join(' '), fill: 'none', stroke: '#d6d3d1', 'stroke-width': 2, 'stroke-linejoin': 'round' }), s('circle', { cx: x(v.length - 1), cy: y(v.at(-1)), r: 4, fill: color }));
  return svg;
}

export function numbersTable(r) {
  const { head, rows } = asRows(r);
  return h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, head.map((x) => h('th', {}, x)))), h('tbody', {}, rows.map((x) => h('tr', {}, x.map((c) => h('td', {}, c)))))));
}

const watch = new ResizeObserver((list) => { for (const e of list) e.target.redraw?.(e.contentRect.width); });
/** Draws result r in box and keeps it fitted to the width. */
export function draw(box, r, { pick, tall } = {}) {
  let last = 0;
  box.redraw = (w) => {
    w = Math.floor(w);
    if (w < 60 || w === last) return;
    last = w; hideTip();
    if (r.empty) return box.replaceChildren(h('p', { class: 'none' }, 'No data here. Try removing a filter.'));
    const kids = r.chart === 'number' ? [h('div', { class: 'big-number' }, fmt(r.total, r.unit), h('small', {}, r.what))]
      : r.chart === 'donut' ? donut(r, w, pick) : r.chart === 'heatmap' ? heat(r, w) : r.chart === 'scatter' ? scatter(r, w)
        : r.chart === 'line' ? lines(r, w, tall) : r.chart === 'column' || r.chart === 'histogram' ? columns(r, w, r.chart === 'column' ? pick : null) : bars(r, w, pick);
    box.replaceChildren(...kids);
  };
  watch.observe(box);
}
