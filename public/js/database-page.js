// Connect to a database and open the files this person is allowed to see.
import { h } from './charts.js';
import { extractRows } from './tables.js';
import { readLink } from './connection-link.js';

const api = async (url, body) => {
  let r;
  try { r = await fetch(url, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Error('The website’s black window was closed. Please start it again.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong.');
  return d;
};
export const pretty = (id) => { const s = id.split('.').pop().replace(/[_-]+/g, ' ').trim() || id; return s[0].toUpperCase() + s.slice(1); };

export function databasePage({ me, onUse, toast }) {
  const el = h('div', { class: 'database' }, h('p', { class: 'none' }, 'Checking…'));
  const run = async (button, words, fn) => {
    const was = button.textContent; button.disabled = true; button.textContent = words;
    try { await fn(); } catch (e) { toast(e.message); }
    button.disabled = false; button.textContent = was;
  };
  function form() {
    let type = 'postgres';
    const f = (label, props) => { const i = h('input', { type: 'text', autocomplete: 'off', ...props }); return [h('label', {}, label, i), i]; };
    const [hostL, host] = f('Address', { placeholder: 'db.company.com' }), [portL, port] = f('Port', { placeholder: '5432', inputMode: 'numeric' });
    const [dbL, db] = f('Database name', {}), [userL, user] = f('User name', {}), [passL, pass] = f('Password', { type: 'password', autocomplete: 'new-password' });
    const secure = h('input', { type: 'checkbox', checked: true }), go = h('button', { class: 'btn main' }, 'Connect'), demo = h('button', { class: 'btn main' }, 'Open example');
    const kinds = h('div', { class: 'choices' }), paint = () => kinds.replaceChildren(...[['postgres', 'PostgreSQL', '5432'], ['mysql', 'MySQL', '3306']].map(([id, n, p]) => h('button', { type: 'button', class: id === type ? 'on' : '', 'aria-pressed': String(id === type), onclick: () => { type = id; port.placeholder = p; paint(); } }, n)));
    paint();
    const [linkL, link] = f('Paste a connection link (optional)', { placeholder: 'postgresql://…', spellcheck: false });
    link.addEventListener('input', () => {
      const x = readLink(link.value); if (!x) return;
      type = x.type; paint(); port.placeholder = type === 'mysql' ? '3306' : '5432';
      host.value = x.host; port.value = x.port; db.value = x.database; user.value = x.user; pass.value = x.password;
      link.value = ''; // it can contain the password, so don't leave it on screen
      if (x.password) go.focus(); else pass.focus();
      toast(x.password ? 'Details filled in. Press Connect.' : 'Details filled in. Now type your password.');
    });
    demo.addEventListener('click', () => run(demo, 'Opening…', async () => files(await api('/api/db/connect', { type: 'example' }))));
    el.replaceChildren(h('div', { class: 'db-split' },
      h('article', { class: 'panel' }, h('div', { class: 'big-icon' }, '🗄️'), h('h2', {}, 'Try an example'), h('p', { class: 'sub' }, 'A made-up company database.'), demo),
      h('form', { class: 'panel', onsubmit: (e) => { e.preventDefault(); run(go, 'Connecting…', async () => {
        const n = port.value.trim(); if (n && !/^\d{1,5}$/.test(n)) throw new Error('The port should be a number.');
        files(await api('/api/db/connect', { type, host: host.value, port: n ? +n : undefined, database: db.value, user: user.value, password: pass.value, secure: secure.checked }));
      }); } }, h('h2', {}, 'Connect your database'), h('div', { class: 'fields one' }, linkL), kinds, h('div', { class: 'fields' }, hostL, portL, dbL, userL, passL), h('label', { class: 'switch' }, secure, ' Secure connection'), go, h('p', { class: 'fine' }, '🔒 Read only. Your password is not saved.'))));
  }
  function files(d) {
    if (!d.connected) return form();
    const card = (f) => {
      if (f.locked) return h('article', { class: 'db-file locked' }, h('i', { 'aria-hidden': 'true' }, '🔒'), h('h3', {}, pretty(f.id)), h('p', {}, 'Access required to view this file'), h('small', {}, 'Managers only'));
      const b = h('button', { class: 'btn soft', onclick: () => run(b, 'Opening…', async () => {
        const r = await api('/api/db/open', { id: f.id }), cells = [r.columns, ...r.rows], src = r.rows.length ? extractRows(cells, cells, true) : null;
        if (!src) throw new Error('This file is empty.');
        if (r.cut) toast(`This file is very big. Showing the first ${r.cut.toLocaleString()} rows.`);
        onUse({ name: pretty(f.id), sheets: [{ name: pretty(f.id), src }] });
      }) }, 'Open');
      return h('article', { class: 'db-file' }, h('i', { 'aria-hidden': 'true' }, '📄'), h('h3', {}, pretty(f.id)), h('p', {}, 'Ready to open'), b);
    };
    const list = [...d.files].sort((a, b) => a.locked - b.locked);
    el.replaceChildren(h('div', { class: 'fixbar' }, h('div', { class: 'status' }, h('b', {}, h('span', { class: 'live' }), ` ${d.label}`), h('small', {}, `Your access: ${me()?.role ?? 'team member'}`)), h('button', { class: 'btn ghost', onclick: async (e) => run(e.target, 'Closing…', async () => files(await api('/api/db/disconnect', {}))) }, 'Disconnect')),
      list.length ? h('div', { class: 'db-files' }, list.map(card)) : h('p', { class: 'none' }, 'Connected. This database has no tables yet. Add one, then refresh this page.'));
  }
  api('/api/db/files').then(files).catch((e) => { form(); toast(e.message); });
  return el;
}
