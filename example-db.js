// A small made-up company database (real SQLite, kept in memory) for trying things out.
import initSqlJs from 'sql.js';

export async function openExample() {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  let s = 11;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, pick = (a) => a[Math.floor(rnd() * a.length)], num = (a, b) => Math.round(a + rnd() * (b - a));
  const day = (m) => `2025-${String(m).padStart(2, '0')}-${String(num(1, 28)).padStart(2, '0')}`;
  const add = (sql, table, rows) => { db.run(sql); const q = db.prepare(`INSERT INTO ${table} VALUES (${rows[0].map(() => '?').join(',')})`); rows.forEach((r) => q.run(r)); q.free(); };
  const months = Array.from({ length: 12 }, (_, i) => i + 1), cities = ['Mumbai', 'Delhi', 'Bengaluru', 'Pune'], items = ['Tea', 'Coffee', 'Snacks', 'Juice', 'Bakery'];
  add('CREATE TABLE sales_orders ("Date" TEXT, "City" TEXT, "Product" TEXT, "Units" INTEGER, "Revenue" INTEGER)', 'sales_orders',
    months.flatMap((m) => Array.from({ length: 18 }, () => { const u = num(5, 60); return [day(m), pick(cities), pick(items), rnd() < 0.02 ? null : u, u * num(80, 260)]; })));
  add('CREATE TABLE stock_levels ("Product" TEXT, "Warehouse" TEXT, "In stock" INTEGER, "Reorder at" INTEGER)', 'stock_levels',
    items.flatMap((p) => cities.map((c) => [p, c, num(20, 900), num(80, 200)])));
  add('CREATE TABLE marketing_spend ("Month" TEXT, "Channel" TEXT, "Spend" INTEGER, "New customers" INTEGER)', 'marketing_spend',
    months.flatMap((m) => ['Search', 'Social', 'Email', 'Events'].map((c) => [`2025-${String(m).padStart(2, '0')}-01`, c, num(8000, 90000), num(10, 240)])));
  add('CREATE TABLE staff_salaries ("Employee" TEXT, "Department" TEXT, "Joined" TEXT, "Salary" INTEGER)', 'staff_salaries',
    Array.from({ length: 40 }, (_, i) => [`Employee ${i + 1}`, pick(['Sales', 'Finance', 'Support', 'Operations']), `20${num(15, 24)}-${String(num(1, 12)).padStart(2, '0')}-10`, num(35, 240) * 10000]));
  add('CREATE TABLE profit_and_loss ("Month" TEXT, "Department" TEXT, "Income" INTEGER, "Costs" INTEGER, "Profit" INTEGER)', 'profit_and_loss',
    months.flatMap((m) => ['Retail', 'Online'].map((d) => { const a = num(400000, 900000), b = num(300000, 700000); return [`2025-${String(m).padStart(2, '0')}-01`, d, a, b, a - b]; })));
  return db;
}
