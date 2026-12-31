import test from 'node:test';
import assert from 'node:assert/strict';
import { canOpen, connect, files, open, disconnect, currentUser } from '../database.js';

const rules = { everyone: ['sales', 'both'], managers: ['salaries', 'both'] };
test('team members only open what is listed for everyone', () => {
  assert.equal(canOpen('team member', 'Sales', rules), true);
  for (const f of ['salaries', 'both', 'not_listed']) assert.equal(canOpen('team member', f, rules), false, f);
  for (const bad of [{}, { everyone: 'sales' }]) assert.equal(canOpen('team member', 'sales', bad), false);
  assert.equal(canOpen('manager', 'not_listed', rules), true);
});
test('locked files are refused by the server, not just hidden', async () => {
  await assert.rejects(open('sales_orders'), /not connected/);
  await connect({ type: 'example' });
  const list = (await files()).files, manager = currentUser().role === 'manager';
  assert.equal(list.length, 5);
  assert.equal(list.find((f) => f.id === 'staff_salaries').locked, !manager);
  if (!manager) await assert.rejects(open('staff_salaries'), (e) => e.status === 403);
  await assert.rejects(open('sales_orders"; DROP TABLE sales_orders; --'), (e) => e.status === 404);
  assert.equal((await open('sales_orders')).rows.length, 216);
  await disconnect(); assert.equal((await files()).connected, false);
});
test('connection links are split correctly', async () => {
  const { readLink } = await import('../public/js/connection-link.js');
  assert.deepEqual(readLink('postgresql://postgres.abc:p@ss:1@db.example.com:5432/postgres'), { type: 'postgres', user: 'postgres.abc', password: 'p@ss:1', host: 'db.example.com', port: '5432', database: 'postgres' });
  assert.equal(readLink('postgresql://u:[YOUR-PASSWORD]@h.com:5432/d?sslmode=require').password, '');
  assert.equal(readLink('hello'), null);
});
