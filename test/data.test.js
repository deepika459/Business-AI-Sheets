import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNumber, extractRows, buildTable, makeDateParser } from '../public/js/tables.js';
import { findIssues, applyChoices } from '../public/js/clean.js';
import { run, interpret, buildCards, bigHighlights, matches, roles, tiles, highlight, change } from '../public/js/insights.js';
import { pagesToTables } from '../public/js/pdf-table.js';

const make = (cells) => { const s = extractRows(cells); return buildTable('t', s.headers, s.rows); };

test('reads money, percent, Indian commas and negatives', () => {
  for (const [a, b] of [['₹1,25,000', 125000], ['$1,234.50', 1234.5], ['(500)', -500], ['-₹20', -20], ['12%', 0.12], ['1.234,56', 1234.56], ['Rs. 99/-', 99]]) assert.equal(parseNumber(a), b, a);
  for (const a of ['00123', 'abc', '12 May', '1-2', '']) assert.equal(parseNumber(a), null, a);
});
test('works out day/month order from the column', () => {
  assert.equal(makeDateParser(['03/04/2025', '25/04/2025'], true).parse('03/04/2025'), Date.UTC(2025, 3, 3));
  assert.equal(makeDateParser(['03/04/2025', '04/25/2025']).parse('03/04/2025'), Date.UTC(2025, 2, 4));
  assert.equal(makeDateParser(['31/02/2025']).parse('31/02/2025'), null);
});
test('skips title lines and empty rows above the table', () => {
  const s = extractRows([['Sales report', null, null], [null, null, null], ['City', 'Sales', 'Qty'], ['Pune', 10, 1], [null, null, null], ['Delhi', 20, 2]]);
  assert.deepEqual(s.headers, ['City', 'Sales', 'Qty']); assert.equal(s.rows.length, 2); assert.equal(s.emptyRows, 1);
});

const messy = [['Region', 'Sales', 'Note'], ['North', 100, 'a'], ['north', 50, 'b'], ['North', 100, 'a'], ['South', null, 'c'], ['South', 'TBC', 'd'], ['South', 30, 'e'], ['South', 40, 'f'], ['South', 20, 'g'], ['South', 10, 'h'], ['South', 25, 'i'], ['Total', 375, null]];
test('finds each kind of problem', () => {
  const ids = findIssues(extractRows(messy)).map((x) => x.id);
  assert.deepEqual(ids, ['totals', 'duplicates', 'spelling:Region', 'bad:Sales', 'blank:Sales']);
});
test('suggested cleaning gives the right totals and leaves the source alone', () => {
  const src = extractRows(messy), before = JSON.stringify(src), r = applyChoices(src, findIssues(src), {});
  assert.equal(r.removedRows, 2); assert.equal(JSON.stringify(src), before);
  const q = run(buildTable('t', r.headers, r.rows), { chart: 'bar', measure: 'Sales', groupBy: 'Region' });
  assert.deepEqual([q.labels, q.main], [['North', 'South'], [150, 125]]);
});
test('every keep/remove/fill choice is respected', () => {
  const src = extractRows(messy), iss = findIssues(src), go = (c, d) => applyChoices(src, iss, c, d);
  assert.equal(go({ totals: 'keep', duplicates: 'keep', 'spelling:Region': 'keep' }).rows.length, 11);
  assert.equal(go({ 'blank:Sales': 'remove', 'bad:Sales': 'remove' }).rows.length, 7);
  assert.equal(go({ 'blank:Sales': 'zero' }).rows.find((r) => r.c[2] === 'c').c[1], 0);
  assert.equal(Math.round(go({ 'blank:Sales': 'average' }).rows.find((r) => r.c[2] === 'c').c[1]), 39);
  assert.deepEqual(go({ 'blank:Sales': 'column' }).headers, ['Region', 'Note']);
  assert.deepEqual(go({}, new Set(['Note'])).headers, ['Region', 'Sales']);
});

test('months across the top become a timeline', () => {
  const t = make([['Product', 'Jan', 'Feb', 'Mar', 'Total'], ['A', 1, 2, 3, 6], ['B', 4, 5, 6, 15]]);
  const r = run(t, { chart: 'line', measure: 'Amount', groupBy: 'Period' });
  assert.deepEqual([r.labels, r.main], [['Jan', 'Feb', 'Mar'], [5, 7, 9]]);
});
const D = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
const sales = make([['Date', 'Region', 'Sales', 'Rate %'], [D(2025, 1, 5), 'N', 100, '10%'], [D(2025, 1, 20), 'S', 50, '20%'], [D(2025, 3, 9), 'N', 200, '30%'], [D(2025, 4, 30), 'S', 150, '40%'], [D(2025, 5, 2), 'N', 10, '50%'], [D(2025, 5, 3), 'E', 5, '60%']]);
test('time charts fill gaps and ignore an unfinished month', () => {
  const r = run(sales, { chart: 'line', measure: 'Sales', groupBy: 'Date', grain: 'month' });
  assert.deepEqual(r.main, [150, 0, 200, 150, 15]); assert.equal(r.partial, true);
  assert.deepEqual(change(r), { by: -0.25, now: 'Apr 2025', before: 'Mar 2025' });
});
test('month-only dates are grouped by month', () => {
  const t = make([['Month', 'Sales'], ['Jan 2025', 1], ['Feb 2025', 2], ['Mar 2025', 4]]), r = run(t, { chart: 'line', measure: 'Sales', groupBy: 'Month' });
  assert.deepEqual([r.main, r.partial], [[1, 2, 4], false]);
});
test('rates are averaged, amounts are added', () => {
  assert.ok(Math.abs(run(sales, { chart: 'number', measure: 'Rate %' }).total - 0.35) < 1e-9);
  assert.equal(run(sales, { chart: 'number', measure: 'Sales' }).total, 515);
});
test('donut parts add up to the total', () => {
  const r = run(sales, { chart: 'donut', measure: 'Sales', groupBy: 'Region' });
  assert.equal(r.series[0].values.reduce((a, b) => a + b), 515); assert.match(highlight(r), /^N makes up 60%/);
});
test('filters work, unknown columns are refused', () => {
  assert.equal(matches(sales, [{ column: 'Region', op: 'is', value: 'n' }, { column: 'Date', op: 'from', value: '2025-03-01' }]).length, 2);
  assert.throws(() => run(sales, { chart: 'bar', groupBy: 'Nope' }), /no column/);
});
test('basic answers understand common questions', () => {
  const q = (s) => interpret(sales, s)?.[0];
  assert.equal(q('Which region is lowest?').sort, 'asc'); assert.equal(q('sales trend by month').chart, 'line');
  assert.equal(q('share of sales by region').chart, 'donut'); assert.equal(q('top 2 region by sales').limit, 2);
  assert.equal(interpret(sales, 'hello there'), null);
});
test('odd tables never crash the pages', () => {
  for (const cells of [[['A'], ['x'], ['y']], [['N'], [1], [2], [3]], [[1, 2], [3, 4], [5, 6]], [['D', 'V'], [D(2025, 1, 1), -5], [D(2025, 1, 2), 0]], [['K', 'V'], ['a', 0], ['b', 0]], [['Only'], ['one']]]) {
    const t = make(cells), idx = matches(t); roles(t); bigHighlights(t, idx); tiles(t, idx);
    for (const p of ['overview', 'trends', 'compare', 'share', 'patterns']) buildCards(t, p).forEach((c) => highlight(run(t, c.q, idx)));
  }
});
test('large file stays fast', () => {
  const rows = [['Date', 'Shop', 'Sales']]; for (let i = 0; i < 100000; i++) rows.push([D(2024, 1 + (i % 24), 1 + (i % 28)), `Shop ${i % 40}`, i % 977]);
  const t0 = Date.now(), s = extractRows(rows), r = applyChoices(s, findIssues(s), { duplicates: 'keep' }), t = buildTable('t', r.headers, r.rows);
  buildCards(t, 'overview').forEach((c) => run(t, c.q)); assert.ok(Date.now() - t0 < 15000, `${Date.now() - t0} ms`);
});
test('PDF words become a table, with blanks in the right column', () => {
  const w = (text, x, y) => ({ text, x, y, w: text.length * 5, h: 10 });
  const p = [w('Monthly report', 10, 200), ...[['City', 'Units', 'Sales'], ['Pune', '3', '300'], ['Delhi', '', '500'], ['Goa', '4', '400']].flatMap((r, i) => r.map((v, k) => w(v, 10 + k * 100, 180 - i * 15)).filter((x) => x.text))];
  assert.deepEqual(pagesToTables([p]), [[['City', 'Units', 'Sales'], ['Pune', '3', '300'], ['Delhi', '', '500'], ['Goa', '4', '400']]]);
});
test('automatic fills: same as above, most common, one cell only', () => {
  const src = extractRows([['City', 'Sales'], ['Pune', 10], [null, 20], [null, 30], ['Delhi', null], ['Pune', 50]]), iss = findIssues(src), city = iss.find((x) => x.id === 'blank:City');
  const go = (id, a, rows) => { const x = iss.find((y) => y.id === id); return applyChoices(src, [rows ? { ...x, rows } : x], { [id]: a }).rows; };
  assert.deepEqual(go('blank:City', 'previous').map((r) => r.c[0]), ['Pune', 'Pune', 'Pune', 'Delhi', 'Pune']);
  assert.deepEqual(go('blank:City', 'common', [1]).map((r) => r.c[0]), ['Pune', 'Pune', null, 'Delhi', 'Pune']);
  assert.equal(go('blank:Sales', 'average')[3].c[1], 27.5); assert.equal(go('blank:Sales', 'remove')[3].line, 6);
  assert.equal(city.col, 0);
});
test('a sheet made on the website keeps its own headings', () => {
  const s = extractRows([['Item', '2024'], ['Tea', '5'], ['', '']], undefined, true); assert.deepEqual(s.headers, ['Item', '2024']); assert.equal(s.rows.length, 1);
});
