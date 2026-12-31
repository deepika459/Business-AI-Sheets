// Make a sheet by typing or pasting, then turn it into charts.
import { h } from './charts.js';
import { createGrid } from './grid.js';
import { extractRows } from './tables.js';

const KEY = 'business-insight-sheet';
const STARTS = {
  Blank: ['Name', 'Amount', ''], Sales: ['Date', 'Product', 'Region', 'Units', 'Revenue'],
  Expenses: ['Date', 'Category', 'Paid to', 'Amount'], Stock: ['Product', 'Location', 'In stock', 'Price'],
};
const empty = (n) => Array(n).fill('');
const make = (heads) => ({ name: 'My sheet', headers: [...heads], rows: Array.from({ length: 15 }, () => empty(heads.length)) });
let sheet = null;
function restore() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (Array.isArray(s?.headers) && s.headers.length && Array.isArray(s.rows) && s.rows.every((r) => Array.isArray(r) && r.length === s.headers.length)) return { name: String(s.name || 'My sheet'), headers: s.headers.map(String), rows: s.rows.map((r) => r.map(String)) }; } catch { /* start fresh */ }
  return make(STARTS.Sales);
}

export function createPage({ onUse, onSave, toast }) {
  sheet ??= restore();
  let timer, warned = false;
  const keep = () => { clearTimeout(timer); timer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(sheet)); } catch { if (!warned) toast('This sheet is too big to remember. Save it as Excel.'); warned = true; } }, 400); };
  const changed = () => { keep(); grid.refresh(); };
  const grid = createGrid({
    wide: true, headers: () => sheet.headers, view: () => sheet.rows.map((_, i) => i), cell: (i, k) => sheet.rows[i][k] ?? '',
    edit: (i, k, t) => { sheet.rows[i][k] = t; keep(); },
    grow: () => { sheet.rows.push(empty(sheet.headers.length)); },
    head: (n, k) => [h('input', { type: 'text', value: n, placeholder: 'Column name', 'aria-label': `Name of column ${k + 1}`, onchange: (e) => { sheet.headers[k] = e.target.value.trim(); keep(); } }),
      sheet.headers.length > 1 ? h('button', { class: 'icon', title: 'Remove column', 'aria-label': `Remove column ${n || k + 1}`, onclick: () => {
        if (sheet.rows.some((r) => r[k]) && !confirm(`Remove “${n || 'this column'}” and what is in it?`)) return;
        sheet.headers.splice(k, 1); sheet.rows.forEach((r) => r.splice(k, 1)); changed();
      } }, '✕') : null],
    paste: (i, k, block) => {
      const width = Math.max(...block.map((r) => r.length));
      // A copied table pasted in the first cell of an empty sheet brings its own headings.
      const fresh = i === 0 && k === 0 && sheet.rows.every((r) => r.every((v) => !v)) && block.length > 1 && block[0].every((v) => v.trim() && Number.isNaN(Number(v.replace(/[,₹$%]/g, ''))));
      if (fresh) { sheet.headers = block.shift().map((v) => v.trim()); sheet.rows = sheet.rows.map(() => empty(width)); }
      while (sheet.headers.length < k + width) { sheet.headers.push(''); sheet.rows.forEach((r) => r.push('')); }
      while (sheet.rows.length < i + block.length) sheet.rows.push(empty(sheet.headers.length));
      block.forEach((r, a) => r.forEach((v, b) => { sheet.rows[i + a][k + b] = v.trim(); }));
      changed(); toast(`${block.length} rows pasted.`);
    },
  });
  const use = (ask) => {
    grid.commit();
    const cells = [sheet.headers.map((n, k) => n || `Column ${k + 1}`), ...sheet.rows], src = extractRows(cells, cells, true);
    if (!src) return toast('Type some data first. Two or three rows is enough.');
    onUse({ name: sheet.name || 'My sheet', sheets: [{ name: sheet.name || 'My sheet', src }], made: true }, ask);
  };
  const pickStart = (n) => {
    if (sheet.rows.some((r) => r.some((v) => v)) && !confirm('Start a new sheet? This replaces what you typed.')) return;
    sheet = make(STARTS[n]); title.value = sheet.name; grid.clear(); grid.el.scrollTop = 0; changed();
  };
  const title = h('input', { type: 'text', class: 'sheet-name', value: sheet.name, 'aria-label': 'Sheet name', maxLength: 80, oninput: (e) => { sheet.name = e.target.value; keep(); } });
  const el = h('div', { class: 'cleaner' },
    h('div', { class: 'fixbar' }, title, h('button', { class: 'btn main', onclick: () => use(false) }, '📊 Make charts'), h('button', { class: 'btn soft', onclick: () => use(true) }, '💬 Ask AI'), h('button', { class: 'btn ghost', onclick: () => {
      grid.commit(); const rows = sheet.rows.filter((r) => r.some((v) => v)); if (!rows.length) return toast('Type some data first.'); onSave(sheet.headers, rows, sheet.name);
    } }, '⬇ Save as Excel')),
    h('div', { class: 'row sheet-tools' }, h('span', { class: 'sub' }, 'Start with'), Object.keys(STARTS).map((n) => h('button', { class: 'btn ghost small', onclick: () => pickStart(n) }, n))),
    grid.el,
    h('div', { class: 'row sheet-tools' }, h('button', { class: 'btn ghost small', onclick: () => { for (let i = 0; i < 10; i++) sheet.rows.push(empty(sheet.headers.length)); changed(); grid.el.scrollTop = grid.el.scrollHeight; } }, '＋ 10 rows'),
      h('button', { class: 'btn ghost small', onclick: () => { sheet.headers.push(''); sheet.rows.forEach((r) => r.push('')); changed(); grid.el.scrollLeft = grid.el.scrollWidth; } }, '＋ Column'), h('span', { class: 'fine flat' }, 'Tip: copy cells in Excel and paste them here. Your sheet is remembered in this browser.')));
  requestAnimationFrame(() => grid.refresh());
  return el;
}
