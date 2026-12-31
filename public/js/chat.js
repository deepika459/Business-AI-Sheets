// The Ask AI panel. Uses Claude when connected, otherwise simple built-in answers.
import { h, draw, numbersTable } from './charts.js';
import { run, roles, highlight, interpret, titleOf, profile, asRows, fmt, change, arrow } from './insights.js';

let S, panel, log, input, chip, connected = false, card = null, busy = false, history = [], session = 0;

const api = async (url, body) => {
  let r;
  try { r = await fetch(url, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Error('The website’s black window was closed. Please start it again.'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
};

export function initChat(state) {
  S = state; panel = document.getElementById('chat'); session++; history = []; card = null; busy = false;
  log = h('div', { class: 'log', role: 'log', 'aria-live': 'polite' });
  chip = h('div', { class: 'attached' });
  input = h('input', { type: 'text', placeholder: 'Ask about your data…', maxLength: 1000, 'aria-label': 'Your question', autocomplete: 'off' });
  panel.replaceChildren(
    h('div', { class: 'chat-head' }, h('div', {}, h('b', {}, 'Ask AI'), h('button', { class: 'mode', id: 'mode', onclick: connectDialog })), h('button', { class: 'icon', 'aria-label': 'Close chat', onclick: () => toggleChat(false) }, '✕')),
    log, chip,
    h('form', { class: 'ask', onsubmit: (e) => { e.preventDefault(); const q = input.value.trim(); if (q && !busy) { input.value = ''; ask(q); } } }, input, h('button', { class: 'btn main', 'aria-label': 'Send' }, '➤')),
  );
  log.append(h('div', { class: 'msg ai' }, h('p', {}, '👋 Ask me anything about your data. Or click a chart first.'), pills(starters())));
  showMode();
  api('/api/status').then((r) => { connected = r.connected; showMode(); }).catch(() => {});
}
function showMode() {
  const b = document.getElementById('mode');
  if (b) { b.textContent = connected ? '● Claude AI' : '○ Basic answers · Connect Claude'; b.className = `mode ${connected ? 'on' : ''}`; b.disabled = connected; }
}
export function toggleChat(open) {
  if (!panel) return;
  panel.hidden = !open;
  document.body.classList.toggle('chatting', open);
  if (open) input.focus({ preventScroll: true });
}

function starters() {
  const R = roles(S.table), m = R.measures[0]?.name ?? 'rows', d = R.dims[0]?.name, out = [];
  if (d) out.push(`Top 5 ${d} by ${m}`);
  if (R.time) out.push(`${m} trend over time`);
  if (R.dims[1]) out.push(`Share of ${m} by ${R.dims[1].name}`);
  return out.length ? out : [`Total ${m}`];
}
function cardQuestions(c) {
  const R = roles(S.table), m = c.q.measure ?? 'rows', time = R.time?.name, g = c.q.groupBy;
  if (c.focus && g !== time) {
    const other = R.dims.find((d) => d.name !== g);
    return [time && `Show ${c.focus} trend over time`, other && `Top ${other.name} for ${c.focus}`, `Total ${m} for ${c.focus}`].filter(Boolean);
  }
  if (c.q.chart === 'scatter') return [`Total ${c.q.measure}`, `Total ${c.q.measure2}`];
  if (g && g === time) return [R.dims[0] && `${m} trend by ${R.dims[0].name}`, `Quarterly ${m} trend`, `Total ${m}`].filter(Boolean);
  if (g) return [`Which ${g} is lowest?`, `Share of ${m} by ${g}`, time && `${m} trend by ${g}`].filter(Boolean);
  return starters();
}
const pills = (list) => h('div', { class: 'pills' }, list.map((q) => h('button', { type: 'button', onclick: () => !busy && ask(q) }, q)));

/** Called when a chart card (or one bar on it) is clicked. */
export function attach(c, focus) {
  card = { ...c, focus };
  chip.replaceChildren(h('span', {}, `📊 ${c.title}${focus ? ` · ${focus}` : ''}`), h('button', { class: 'icon', 'aria-label': 'Stop asking about this chart', onclick: detach }, '✕'));
  document.querySelectorAll('.card.picked').forEach((e) => e.classList.remove('picked'));
  const old = log.querySelector('.hint'); old?.remove();
  log.append(h('div', { class: 'msg ai hint' }, h('p', {}, 'What would you like to know about ', h('b', {}, focus || c.title), '?'), pills(cardQuestions(card))));
  toggleChat(true); log.scrollTop = log.scrollHeight;
}
export function detach() { card = null; chip?.replaceChildren(); log?.querySelector('.hint')?.remove(); document.querySelectorAll('.card.picked').forEach((e) => e.classList.remove('picked')); }

const clean = (q) => Object.fromEntries(Object.entries(q).filter(([, v]) => v != null));
const filterNote = () => S.filters.map((f) => f.label).join(', ');

async function ask(question) {
  const mine = session, table = S.table, idx = S.idx, used = card;
  busy = true;
  log.querySelector('.hint')?.remove();
  log.append(h('div', { class: 'msg me' }, question));
  const wait = h('div', { class: 'msg ai' }, h('div', { class: 'dots', 'aria-label': 'Thinking' }, h('i'), h('i'), h('i')));
  log.append(wait); log.scrollTop = log.scrollHeight;
  let out;
  try { out = connected ? await withClaude(question, table, idx, used) : builtIn(question, table, idx, used); } catch (e) {
    out = builtIn(question, table, idx, used);
    out.note = `${e.message} Here is a basic answer.`;
  }
  if (mine !== session) return; // a new file was opened meanwhile
  busy = false;
  history.push({ question, answer: [out.headline, ...(out.charts ?? []).map((c) => `[chart: ${c.title}]`)].join(' ').slice(0, 3900) });
  history = history.slice(-6);
  render(wait, out);
}

async function withClaude(question, table, idx, used) {
  const prof = profile(table);
  const context = [
    used && `The user clicked the chart "${used.title}"${used.focus ? `, on "${used.focus}"` : ''}. It was made with: ${JSON.stringify(used.q)}`,
    S.filters.length && `Page filters on: ${filterNote()}`,
  ].filter(Boolean).join('\n').slice(0, 3900);
  const plan = await api('/api/chat', { question, profile: prof, history, context });
  if (!plan.can_answer) return { headline: plan.reply || 'Your data doesn’t cover that.', charts: [], by: 'Claude AI' };
  const charts = [];
  for (const { title, ...q } of plan.charts.slice(0, 3)) {
    try { const c = clean(q), r = run(table, c, idx); if (!r.empty) charts.push({ title, q: c, r }); } catch (e) { console.warn('Skipped a chart:', e.message); }
  }
  if (!charts.length) return { headline: 'I found no data for that. Try asking another way.', charts: [], by: 'Claude AI' };
  const results = charts.map((c) => {
    const { head, rows } = asRows(c.r);
    return c.r.chart === 'scatter' ? { title: c.title, finding: highlight(c.r), correlation: +c.r.r.toFixed(2) }
      : { title: c.title, finding: highlight(c.r), total: c.r.total == null ? undefined : fmt(c.r.total, c.r.unit, false), groups: c.r.groups, last_period_unfinished: c.r.partial || undefined, columns: head, rows: rows.slice(-60), rows_shown: rows.length > 60 ? `last 60 of ${rows.length}` : undefined };
  });
  const a = await api('/api/chat', { question, profile: prof, history, context, results });
  return { headline: a.headline, points: a.points.slice(0, 3), next: a.next_questions.slice(0, 2), charts, by: 'Claude AI' };
}

function builtIn(question, table, idx, used) {
  const by = 'Basic answer';
  try {
    const plan = interpret(table, question, used);
    if (plan?.missing === 'time') return { headline: 'There are no dates in this data, so I can’t show a trend.', charts: [], next: starters(), by };
    if (!plan) return { headline: 'I didn’t catch that. Try using a column name.', charts: [], next: starters(), by };
    const charts = plan.map((q) => ({ title: titleOf(table, clean(q)), q: clean(q), r: run(table, clean(q), idx) }));
    const live = charts.filter((c) => !c.r.empty);
    if (!live.length) return { headline: 'No data matches that. Try removing a filter.', charts: [], next: starters(), by };
    const r = live[0].r, points = [], c = change(r);
    if (r.main && r.total != null && r.chart !== 'number') points.push({ label: r.agg === 'avg' ? 'Average' : 'Total', value: fmt(r.total, r.unit), direction: 'none' });
    if (c) points.push({ label: `${c.now} vs ${c.before}`, value: arrow(c.by).slice(2), direction: c.by > 0 ? 'up' : c.by < 0 ? 'down' : 'none' });
    return { headline: highlight(r), points, charts: live, by };
  } catch (e) { return { headline: e.message, charts: [], next: starters(), by }; }
}

function render(box, out) {
  const parts = [h('p', { class: 'headline' }, out.headline)];
  if (out.points?.length) parts.push(h('div', { class: 'facts' }, out.points.map((p) => h('div', {}, h('b', {}, p.direction === 'up' ? `▲ ${p.value}` : p.direction === 'down' ? `▼ ${p.value}` : p.value), h('small', {}, p.label)))));
  const boxes = [];
  for (const c of out.charts ?? []) {
    const b = h('div', { class: 'plot' }); boxes.push([b, c]);
    let flip = false;
    parts.push(h('div', { class: 'mini' }, h('div', { class: 'mini-head' }, h('b', {}, c.title), h('button', { class: 'link', onclick: (e) => {
      flip = !flip; e.target.textContent = flip ? 'Chart' : 'Numbers';
      b.style.display = flip ? 'none' : ''; if (flip) b.after(numbersTable(c.r)); else b.nextElementSibling?.remove();
    } }, 'Numbers')), b));
  }
  if (out.next?.length) parts.push(pills(out.next));
  parts.push(h('small', { class: 'by' }, [out.note, out.by, S.filters.length && `Filtered: ${filterNote()}`].filter(Boolean).join(' · ')));
  box.replaceChildren(...parts);
  boxes.forEach(([b, c]) => draw(b, c.r));
  log.scrollTop = box.offsetTop - 60;
}

function connectDialog() {
  const key = h('input', { type: 'password', placeholder: 'sk-ant-…', autocomplete: 'off', 'aria-label': 'Claude key' }), err = h('p', { class: 'error' });
  const go = h('button', { class: 'btn main' }, 'Connect');
  const d = h('dialog', { class: 'dialog', onclose: () => d.remove() },
    h('form', { onsubmit: async (e) => {
      e.preventDefault(); err.textContent = ''; go.disabled = true; go.textContent = 'Checking…';
      try { await api('/api/connect', { key: key.value }); connected = true; showMode(); d.close(); } catch (x) { err.textContent = x.message; }
      go.disabled = false; go.textContent = 'Connect';
    } }, h('h2', {}, 'Connect Claude AI'),
    h('ol', {}, h('li', {}, 'Open ', h('a', { href: 'https://platform.claude.com/keys/api-keys', target: '_blank', rel: 'noopener' }, 'the Claude key page'), ' and sign in.'), h('li', {}, 'Create a key and copy it.'), h('li', {}, 'Paste it here.')),
    key, err,
    h('p', { class: 'fine' }, 'Claude charges a small amount per question. Your key is saved only on this computer. Column names, common values and chart totals are sent to Claude. The file itself is not.'),
    h('div', { class: 'row end' }, h('button', { type: 'button', class: 'btn ghost', onclick: () => d.close() }, 'Not now'), go)));
  document.body.append(d); d.showModal();
}
