// Database connection. Read-only, and every request is checked against the person's access level.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import mysql from 'mysql2/promise';
import { openExample } from './example-db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const MAX_ROWS = 100_000;
const readJson = (name) => { try { return JSON.parse(fs.readFileSync(path.join(here, 'config', name), 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; } };

export function currentUser() {
  const u = readJson('user.json');
  // Anything other than exactly "manager" gets the lower level.
  return { name: String(u.name || 'User'), organization: String(u.organization || ''), role: String(u.role).trim().toLowerCase() === 'manager' ? 'manager' : 'team member' };
}
/** Files nobody has listed yet are for managers only, so nothing is shown by accident. */
export function canOpen(role, file, rules = readJson('access.json')) {
  if (role === 'manager') return true;
  const has = (list) => Array.isArray(list) && list.some((x) => String(x).toLowerCase() === file.toLowerCase());
  return has(rules.everyone) && !has(rules.managers);
}

const plain = (v) => (v == null ? null : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v instanceof Date ? v.toISOString() : Buffer.isBuffer(v) || v instanceof Uint8Array ? '(file)' : typeof v === 'object' ? JSON.stringify(v) : typeof v === 'bigint' ? String(v) : v);
// Dates stay as written; turning them into local time could move them by a day.
const dateTypes = new Set([1082, 1114, 1184]);
const pgTypes = { getTypeParser: (id, format) => (dateTypes.has(id) ? (v) => v : pg.types.getTypeParser(id, format)) };

// Supabase signs its databases with its own certificate, so we check against that one.
const isSupabase = (host) => /\.supabase\.(com|co)$/i.test(host);
const secureFor = (host) => (isSupabase(host) ? { ca: fs.readFileSync(path.join(here, 'certs', 'supabase-ca-2021.crt'), 'utf8') } : true);
// Supabase's own logins, secrets and settings are never shown, not even to managers.
const SUPABASE_INTERNAL = ['auth', 'extensions', 'graphql', 'graphql_public', 'net', 'pgbouncer', 'pgmq', 'pgsodium', 'pgsodium_masks', 'realtime', 'storage', 'supabase_functions', 'supabase_migrations', 'vault', 'cron'];

const drivers = {
  async example() {
    const db = await openExample();
    const all = (sql) => db.exec(sql)[0] ?? { columns: [], values: [] };
    const q = (n) => `"${n.replace(/"/g, '""')}"`;
    return {
      label: 'Example company database',
      list: async () => all("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").values.map(([n]) => ({ id: n, from: q(n) })),
      read: async (f) => { const r = all(`SELECT * FROM ${f.from} LIMIT ${MAX_ROWS + 1}`); return { columns: r.columns, rows: r.values }; },
      close: async () => db.close(),
    };
  },
  async postgres(o, lost) {
    const c = new pg.Client({ host: o.host, port: o.port || 5432, database: o.database, user: o.user, password: o.password, ssl: o.secure ? secureFor(o.host) : false, connectionTimeoutMillis: 10000, query_timeout: 60000, types: pgTypes });
    c.on('error', lost);
    try { await c.connect(); await c.query('SET default_transaction_read_only = on'); } catch (e) { c.end().catch(() => {}); throw e; }
    const q = (n) => `"${n.replace(/"/g, '""')}"`;
    return {
      label: isSupabase(o.host) ? 'Supabase' : o.database,
      list: async () => (await c.query(`SELECT table_schema AS s, table_name AS n FROM information_schema.tables
        WHERE table_schema NOT IN ('pg_catalog', 'information_schema') AND table_type IN ('BASE TABLE', 'VIEW')
        AND has_table_privilege(quote_ident(table_schema) || '.' || quote_ident(table_name), 'SELECT') ORDER BY 1, 2`)).rows
        .filter((r) => !isSupabase(o.host) || !SUPABASE_INTERNAL.includes(r.s))
        .map((r) => ({ id: r.s === 'public' ? r.n : `${r.s}.${r.n}`, from: `${q(r.s)}.${q(r.n)}` })),
      read: async (f) => { const r = await c.query({ text: `SELECT * FROM ${f.from} LIMIT ${MAX_ROWS + 1}`, rowMode: 'array' }); return { columns: r.fields.map((x) => x.name), rows: r.rows }; },
      close: () => c.end(),
    };
  },
  async mysql(o, lost) {
    const c = await mysql.createConnection({ host: o.host, port: o.port || 3306, database: o.database, user: o.user, password: o.password, ssl: o.secure ? {} : undefined, connectTimeout: 10000, dateStrings: true, supportBigNumbers: true, bigNumberStrings: true });
    c.on('error', lost);
    const q = (n) => `\`${n.replace(/`/g, '``')}\``;
    try { await c.query('SET SESSION TRANSACTION READ ONLY'); } catch (e) { c.destroy(); throw e; }
    return {
      label: o.database,
      list: async () => (await c.query({ sql: 'SELECT table_name AS n FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name', rowsAsArray: true }))[0].map(([n]) => ({ id: String(n), from: q(String(n)) })),
      read: async (f) => { const [rows, fields] = await c.query({ sql: `SELECT * FROM ${f.from} LIMIT ${MAX_ROWS + 1}`, rowsAsArray: true, timeout: 60000 }); return { columns: fields.map((x) => x.name), rows }; },
      close: () => c.end(),
    };
  },
};

function friendly(e) {
  const code = String(e.code || ''), msg = String(e.message || '');
  if (/ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|EAI_AGAIN/.test(code)) return 'No database answered at that address. Check the address and port.';
  if (/ETIMEDOUT/.test(code) || /timeout/i.test(msg)) return 'The database took too long to answer. Are you on the right network or VPN?';
  if (/28P01|28000|ER_ACCESS_DENIED/.test(code)) return 'Wrong user name or password.';
  if (/3D000|ER_BAD_DB/.test(code)) return 'There is no database with that name.';
  if (/ssl|tls|certificate|secure/i.test(msg) || /SSL|CERT/.test(code)) return 'The secure connection failed. Ask your database admin whether to use one.';
  return 'Could not connect. Please check the details.';
}

let live = null;
const fail = (status, message) => Object.assign(new Error(message), { status, friendly: true });
export async function disconnect() { const old = live; live = null; if (old) await Promise.resolve(old.close()).catch(() => {}); }

export async function connect(o) {
  if (!Object.hasOwn(drivers, o.type)) throw fail(400, 'Choose a type of database.');
  let next;
  const lost = (e) => { console.error('Database connection lost:', e.code || e.message); if (live === next) live = null; };
  try { next = await drivers[o.type](o, lost); } catch (e) { console.error('Database problem:', e.code || e.message); throw fail(400, friendly(e)); }
  await disconnect();
  live = next;
}
export async function files() {
  if (!live) return { connected: false, files: [] };
  const { role } = currentUser(), rules = readJson('access.json');
  const list = await live.list();
  return { connected: true, label: live.label, files: list.map((f) => ({ id: f.id, locked: !canOpen(role, f.id, rules) })) };
}
export async function open(id) {
  if (!live) throw fail(409, 'The database is not connected. Please connect again.');
  const f = (await live.list()).find((x) => x.id === id); // only names the database gave us
  if (!f) throw fail(404, 'That file is no longer there.');
  if (!canOpen(currentUser().role, f.id)) throw fail(403, 'Access required to view this file. Please ask a manager.');
  const { columns, rows } = await live.read(f);
  return { columns, rows: rows.slice(0, MAX_ROWS).map((r) => r.map(plain)), cut: rows.length > MAX_ROWS ? MAX_ROWS : 0 };
}
