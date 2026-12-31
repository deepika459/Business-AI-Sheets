// An Excel-like sheet. Only the rows on screen are drawn, so big files stay quick.
import { h } from './charts.js';
const ROW = 34, NUM = 56;

// Wait for a click to finish before redrawing, or the clicked button would vanish.
let down = false;
addEventListener('pointerdown', () => { down = true; }, true);
for (const e of ['pointerup', 'pointercancel']) addEventListener(e, () => { down = false; }, true);
export const settle = (fn) => (down ? addEventListener('pointerup', () => setTimeout(fn), { once: true }) : fn());

/** o: headers(), view() row indexes, cell(i,k) text, edit(i,k,text), and optional num, rowClass, cellClass, head, popup, paste, grow */
export function createGrid(o) {
  const cols = h('colgroup'), head = h('tr'), body = h('tbody'), layer = h('div', { class: 'pop-layer' });
  const table = h('table', { class: 'sheet' }, cols, h('thead', {}, head), body);
  const el = h('div', { class: 'sheet-wrap' }, table, layer);
  let act = null, draft = null, painting = false, widths = [], from = -1, to = -1;

  const commit = () => {
    if (!act || draft == null) return;
    const { i, k } = act, text = draft; draft = null;
    if (text !== o.cell(i, k)) o.edit(i, k, text);
  };
  const reveal = (pos, k) => {
    const top = pos * ROW, room = el.clientHeight - 44, left = widths.slice(0, k).reduce((a, b) => a + b, 0);
    if (top < el.scrollTop || top + ROW > el.scrollTop + room) el.scrollTop = Math.max(0, top - room / 2);
    if (left < el.scrollLeft || left + widths[k] > el.scrollLeft + el.clientWidth - NUM) el.scrollLeft = Math.max(0, left - 60);
  };
  function select(i, k) {
    commit();
    const pos = o.view().indexOf(i);
    act = pos < 0 ? null : { i, k }; draft = null;
    if (act) reveal(pos, k);
    paint(true);
  }
  const move = (dr, dc) => {
    if (!act) return;
    const v = o.view(), n = o.headers().length; let pos = v.indexOf(act.i) + dr, k = act.k + dc;
    if (k >= n) { k = 0; pos++; } if (k < 0) { k = n - 1; pos--; }
    commit();
    if (pos >= o.view().length && o.grow) o.grow();
    const now = o.view();
    if (pos < 0 || pos >= now.length) return paint(true);
    select(now[pos], k);
  };

  function paint(force) {
    const v = o.view(), names = o.headers(), a = Math.max(0, Math.floor(el.scrollTop / ROW) - 8), b = Math.min(v.length, a + Math.ceil((el.clientHeight || 500) / ROW) + 18);
    if (!force && a === from && b === to) return;
    from = a; to = b; painting = true;
    let input = null;
    const pad = (n) => h('tr', { class: 'pad', style: `height:${n * ROW}px` });
    body.replaceChildren(pad(a), ...v.slice(a, b).map((i) => h('tr', { class: o.rowClass?.(i) || '' }, h('td', { class: 'rownum' }, String(o.num ? o.num(i) : i + 1)),
      names.map((name, k) => {
        const td = h('td', { class: o.cellClass?.(i, k) || '' });
        td.pos = [i, k];
        if (act && act.i === i && act.k === k) {
          input = h('input', { type: 'text', value: draft ?? o.cell(i, k), 'aria-label': `${name}, row ${o.num ? o.num(i) : i + 1}`, autocomplete: 'off', spellcheck: false });
          td.append(input); td.classList.add('active');
        } else td.textContent = o.cell(i, k);
        return td;
      }))), pad(v.length - b));
    layer.replaceChildren();
    if (input) {
      input.focus({ preventScroll: true }); if (draft == null) input.select();
      const pop = o.popup?.(act.i, act.k);
      if (pop) {
        const pos = v.indexOf(act.i), left = NUM + widths.slice(0, act.k).reduce((x, y) => x + y, 0), box = h('div', { class: 'pop' }, pop);
        box.addEventListener('mousedown', (e) => { if (!e.target.closest('input')) e.preventDefault(); e.stopPropagation(); });
        layer.append(box);
        const low = (pos + 1) * ROW + 40 - el.scrollTop + box.offsetHeight > el.clientHeight && pos * ROW - el.scrollTop > box.offsetHeight;
        box.style.top = `${low ? pos * ROW + 34 - box.offsetHeight : (pos + 1) * ROW + 40}px`;
        box.style.left = `${Math.max(el.scrollLeft + 8, Math.min(left, el.scrollLeft + el.clientWidth - box.offsetWidth - 24))}px`;
      }
    }
    painting = false;
  }
  function refresh() {
    const names = o.headers(), v = o.view();
    widths = names.map((n, k) => { let m = String(n).length + 4; for (let r = 0; r < Math.min(60, v.length); r++) m = Math.max(m, o.cell(v[r], k).length); return Math.min(240, Math.max(o.wide ? 130 : 96, m * 8 + 26)); });
    cols.replaceChildren(h('col', { style: `width:${NUM}px` }), ...widths.map((w) => h('col', { style: `width:${w}px` })));
    table.style.width = `${NUM + widths.reduce((a, b) => a + b, 0)}px`;
    head.replaceChildren(h('th', { class: 'rownum' }), ...names.map((n, k) => h('th', {}, o.head ? o.head(n, k) : n)));
    if (act && (!v.includes(act.i) || act.k >= names.length)) { act = null; draft = null; }
    paint(true);
  }
  body.addEventListener('mousedown', (e) => {
    const td = e.target.closest('td');
    if (!td?.pos || e.target.tagName === 'INPUT') return;
    e.preventDefault(); select(...td.pos);
  });
  body.addEventListener('input', (e) => { draft = e.target.value; });
  body.addEventListener('focusout', (e) => { if (!painting && !el.contains(e.relatedTarget)) { commit(); settle(() => { if (!el.contains(document.activeElement)) { act = null; paint(true); } }); } });
  body.addEventListener('keydown', (e) => {
    const inp = e.target, go = { Enter: [e.shiftKey ? -1 : 1, 0], Tab: [0, e.shiftKey ? -1 : 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (go) { e.preventDefault(); move(...go); }
    else if (e.key === 'ArrowRight' && inp.selectionStart === inp.value.length && inp.selectionStart === inp.selectionEnd) { e.preventDefault(); move(0, 1); }
    else if (e.key === 'ArrowLeft' && inp.selectionEnd === 0) { e.preventDefault(); move(0, -1); }
    else if (e.key === 'Escape') { act = null; draft = null; paint(true); }
  });
  body.addEventListener('paste', (e) => {
    const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    if (!o.paste || !/[\t\n]/.test(text)) return;
    e.preventDefault(); draft = null; o.paste(act.i, act.k, text.split('\n').map((l) => l.split('\t')));
  });
  el.addEventListener('scroll', () => paint(false));
  new ResizeObserver(() => paint(false)).observe(el);
  return { el, refresh, select, commit, clear: () => { act = null; draft = null; }, active: () => act };
}
