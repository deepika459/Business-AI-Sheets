// Turns raw rows from a file into a typed table (numbers, dates, categories).
// No page code in here, so it can be tested on its own.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_RE = '(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)';
const DAY = 86400000;
const BLANKS = new Set(['', '-', '--', '—', 'n/a', 'na', '#n/a', 'null', 'nil', 'none', 'nan', 'blank']);

export const isBlank = (v) => v == null || (typeof v === 'string' && BLANKS.has(v.trim().toLowerCase())) || (typeof v === 'number' && Number.isNaN(v));

export function parseNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  let s = v.trim();
  if (!s) return null;
  let sign = 1;
  if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1).trim(); }
  if (/^[-−]/.test(s)) { sign = -sign; s = s.slice(1).trim(); }
  s = s.replace(/^(rs\.?|inr|usd|eur|gbp|[₹$€£¥])\s*/i, '').replace(/\s*(rs\.?|inr|usd|eur|gbp|[₹$€£¥]|\/-)$/i, '');
  if (/^[-−]/.test(s)) { sign = -sign; s = s.slice(1).trim(); }
  let scale = 1;
  if (/%$/.test(s)) { scale = 0.01; s = s.slice(0, -1).trim(); }
  if (/^0\d+$/.test(s)) return null; // 00123 is a code, not an amount
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{2,3})*(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  if (!/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null;
  return sign * parseFloat(s) * scale;
}

const utc = (y, m, d) => {
  const t = Date.UTC(y, m, d), x = new Date(t);
  return x.getUTCMonth() === m && x.getUTCDate() === d ? t : null;
};
const fullYear = (y) => (y.length === 2 ? 2000 + +y : +y);
const monthIndex = (s) => MONTHS.indexOf(s.toLowerCase().slice(0, 3));

const DATE_FORMS = {
  iso: [/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/, (m) => utc(+m[1], m[2] - 1, +m[3])],
  dMon: [new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?[-/ ]${MONTH_RE}[-/, ]+(\\d{4}|\\d{2})$`, 'i'), (m) => utc(fullYear(m[3]), monthIndex(m[2]), +m[1])],
  monD: [new RegExp(`^${MONTH_RE} (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})$`, 'i'), (m) => utc(+m[3], monthIndex(m[1]), +m[2])],
  monY: [new RegExp(`^${MONTH_RE}[-/ ,']+(\\d{4}|\\d{2})$`, 'i'), (m) => utc(fullYear(m[2]), monthIndex(m[1]), 1)],
  yM: [/^(\d{4})-(\d{2})$/, (m) => (m[2] >= 1 && m[2] <= 12 ? utc(+m[1], m[2] - 1, 1) : null)],
};
const SLASH = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?: .*)?$/;

// Works out day/month order from the whole column, because 03/04 alone is unclear.
export function makeDateParser(values, preferMonthFirst = false) {
  let dayFirst = 0, monthFirst = 0, slashes = 0;
  for (const v of values) {
    const m = typeof v === 'string' && v.trim().match(SLASH);
    if (!m) continue;
    slashes++;
    if (+m[1] > 12) dayFirst++;
    if (+m[2] > 12) monthFirst++;
  }
  const mdy = monthFirst > dayFirst || (monthFirst === dayFirst && preferMonthFirst);
  const parse = (v) => {
    if (v instanceof Date) return Number.isNaN(+v) ? null : Math.floor(+v / DAY) * DAY;
    if (typeof v !== 'string') return null;
    const s = v.trim();
    const m = s.match(SLASH);
    if (m) return mdy ? utc(fullYear(m[3]), m[1] - 1, +m[2]) : utc(fullYear(m[3]), m[2] - 1, +m[1]);
    for (const [re, make] of Object.values(DATE_FORMS)) {
      const hit = s.match(re);
      if (hit) return make(hit);
    }
    return null;
  };
  return { parse, ambiguous: slashes > 0 && !dayFirst && !monthFirst, mdy };
}

// ---- finding the table inside a sheet ------------------------------------

const tidy = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : v);

/** cells: raw values, text: what Excel shows on screen (used for currency and %). */
export function extractRows(cells, text = cells, firstRowIsHeader = false) {
  const count = (r) => r.reduce((n, v) => n + (isBlank(v) ? 0 : 1), 0);
  const widest = Math.max(0, ...cells.slice(0, 200).map(count));
  if (!widest) return null;

  let head = firstRowIsHeader ? 0 : -1;
  for (let i = 0; !firstRowIsHeader && i < Math.min(cells.length, 25); i++) {
    const row = cells[i].filter((v) => !isBlank(v));
    if (row.length < Math.max(1, widest * 0.6)) continue;
    const words = row.filter((v) => typeof v === 'string' && parseNumber(v) == null).length;
    // Headings are words; a row such as Product, 2022, 2023, 2024 also counts.
    const years = row.filter((v) => /^(19|20)\d\d$/.test(String(v))).length;
    const dates = row.filter((v) => v instanceof Date).length;
    if (words >= row.length * 0.7 || (words >= 1 && words + years + dates === row.length && years + dates >= 2)) head = i;
    break;
  }

  const width = Math.max(...cells.map((r) => r.length));
  const body = cells.slice(head + 1), bodyText = text.slice(head + 1);
  const rows = [];
  let emptyRows = 0;
  body.forEach((r, i) => {
    if (!count(r)) { emptyRows++; return; }
    const c = [], t = [];
    for (let k = 0; k < width; k++) {
      c.push(isBlank(r[k]) ? null : tidy(r[k]));
      t.push(bodyText[i]?.[k] == null ? '' : String(bodyText[i][k]).trim());
    }
    rows.push({ c, t, line: head + 2 + i });
  });
  if (!rows.length) return null;

  const used = new Set();
  const cols = [];
  let emptyCols = 0;
  for (let k = 0; k < width; k++) {
    const title = head >= 0 ? cells[head][k] : null;
    if (!rows.some((r) => r.c[k] != null)) { if (!isBlank(title)) emptyCols++; continue; }
    let name = isBlank(title) ? `Column ${k + 1}` : title instanceof Date
      ? `${cap(MONTHS[title.getUTCMonth()])} ${title.getUTCFullYear()}` : String(tidy(title));
    const base = name;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    used.add(name.toLowerCase());
    cols.push({ k, name });
  }
  return {
    headers: cols.map((c) => c.name),
    rows: rows.map((r) => ({ c: cols.map((c) => r.c[c.k]), t: cols.map((c) => r.t[c.k]), line: r.line })),
    emptyRows, emptyCols, hadHeader: head >= 0,
  };
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);

// ---- working out what each column is ------------------------------------

const ID_NAME = /(^|[\s_.-])(id|code|phone|mobile|contact|pin|pincode|zip|postcode|sku|serial|gstin?|barcode)$|(invoice|order|bill|receipt|transaction|txn|account|roll|s|sr|serial|ref|po)[\s_.-]*(no|num|number|#)\.?$|^#$/i;
const AVG_NAME = /rate|ratio|%|percent|price|avg|average|mean|score|rating|\bage\b|temperature|margin %|per unit|per hour/i;
const QUARTER = /^(?:q([1-4])(?:[ -]*(?:fy)?\s*'?(\d{2,4}))?|(\d{4})[ -]*q([1-4]))$/i;

function periodOf(v, name) {
  if (typeof v === 'number') {
    if (Number.isInteger(v) && v >= 1900 && v <= 2100 && /year|\bfy\b|^yr/i.test(name)) return { key: v, label: String(v) };
    if (Number.isInteger(v) && v >= 1 && v <= 12 && /^month( ?(no|num|number))?$/i.test(name)) return { key: v - 1, label: cap(MONTHS[v - 1]), month: true };
    return null;
  }
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (new RegExp(`^${MONTH_RE}$`, 'i').test(s)) return { key: monthIndex(s), label: cap(MONTHS[monthIndex(s)]), month: true };
  const q = s.match(QUARTER);
  if (q) {
    const quarter = +(q[1] || q[4]), y = q[2] || q[3];
    return { key: (y ? fullYear(y) : 0) * 10 + quarter, label: y ? `Q${quarter} ${fullYear(y)}` : `Q${quarter}` };
  }
  if (/^(fy ?)?(19|20)\d\d( ?[-/] ?\d{2,4})?$/i.test(s) && (/year|\bfy\b/i.test(name) || !/^\d{4}$/.test(s))) return { key: +s.match(/\d{4}/)[0], label: s };
  return null;
}

/** Returns { type, values, ... }. type is number, date, period, category, text or id. */
export function inferColumn(name, raw, texts = [], opts = {}) {
  const present = [];
  raw.forEach((v, i) => { if (!isBlank(v)) present.push(i); });
  const n = present.length || 1;
  const most = (hits) => hits >= n * 0.8;
  const base = { name, bad: [] };
  const badOf = (values) => present.filter((i) => values[i] == null);

  const periods = raw.map((v) => (isBlank(v) ? null : periodOf(v, name)));
  if (most(periods.filter(Boolean).length)) {
    const seen = [], keys = new Map();
    for (const p of periods) if (p && !keys.has(p.label)) { keys.set(p.label, p.key); seen.push(p); }
    let order = [...keys].sort((a, b) => a[1] - b[1]).map((e) => e[0]);
    // Financial years often run Apr to Mar: keep the file's own starting month.
    if (seen.every((p) => p.month) && seen.length > 2) {
      const at = order.indexOf(seen[0].label), turned = [...order.slice(at), ...order.slice(0, at)];
      if (turned.every((l, i) => l === seen[i].label)) order = turned;
    }
    const values = periods.map((p) => p?.label ?? null);
    return { ...base, type: 'period', values, order, bad: badOf(values) };
  }

  const nums = raw.map(parseNumber);
  if (most(nums.filter((v) => v != null).length)) {
    if (ID_NAME.test(name)) return { ...base, type: 'id', values: raw.map((v) => (isBlank(v) ? null : String(v))) };
    let percent = 0, symbol = {};
    for (const i of present) {
      const t = `${texts[i] ?? ''}`;
      if (/%\s*$/.test(t) || (typeof raw[i] === 'string' && /%\s*$/.test(raw[i]))) percent++;
      const m = t.match(/₹|\$|€|£|¥|\brs\.?|\binr\b/i);
      if (m) { const s = /rs|inr/i.test(m[0]) ? '₹' : m[0]; symbol[s] = (symbol[s] || 0) + 1; }
    }
    const top = Object.entries(symbol).sort((a, b) => b[1] - a[1])[0];
    const isPercent = percent > n / 2;
    return {
      ...base, type: 'number', values: nums, bad: badOf(nums),
      percent: isPercent, currency: top && top[1] > n / 3 ? top[0] : '',
      agg: isPercent || AVG_NAME.test(name) ? 'avg' : 'sum',
    };
  }

  const dp = makeDateParser(raw, opts.monthFirst);
  const dates = raw.map((v) => (isBlank(v) ? null : dp.parse(v)));
  if (most(dates.filter((v) => v != null).length)) {
    return { ...base, type: 'date', values: dates, bad: badOf(dates), ambiguous: dp.ambiguous, mdy: dp.mdy };
  }

  const values = raw.map((v) => (isBlank(v) ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v)));
  const distinct = new Set(values.filter((v) => v != null)).size;
  let type = distinct <= 30 || distinct <= n * 0.5 ? 'category' : 'text';
  if (ID_NAME.test(name) && distinct > n * 0.5) type = 'id';
  return { ...base, type, values, distinct };
}

/** Sheets with months across the top (Product, Jan, Feb, Mar) become one row per month. */
function unpivot(headers, rows, columns, opts) {
  const isPeriodHead = (h) => periodOf(h, '') || makeDateParser([h]).parse(h) != null || /^(19|20)\d\d$/.test(h);
  const wide = headers.map((h, i) => i).filter((i) => columns[i].type === 'number' && isPeriodHead(headers[i]));
  if (wide.length < 3) return null;
  const sheetHasTime = columns.some((c) => c.type === 'date' || c.type === 'period');
  if (sheetHasTime) return null;
  const keep = headers.map((h, i) => i).filter((i) => !wide.includes(i) && !(columns[i].type === 'number' && /total|average|avg/i.test(headers[i])));
  const outRows = [];
  for (const r of rows) for (const w of wide) {
    outRows.push({ c: [...keep.map((i) => r.c[i]), headers[w], r.c[w]], t: [...keep.map((i) => r.t[i]), headers[w], r.t[w]] });
  }
  const years = wide.every((i) => /^\d{4}$/.test(headers[i]));
  return { headers: [...keep.map((i) => headers[i]), years ? 'Year' : 'Period', 'Amount'], rows: outRows };
}

export function buildTable(name, headers, rows, opts = {}) {
  const infer = (hs, rs) => hs.map((h, i) => inferColumn(h, rs.map((r) => r.c[i]), rs.map((r) => r.t[i]), opts));
  let columns = infer(headers, rows);
  const notes = [];
  const flat = unpivot(headers, rows, columns, opts);
  if (flat) {
    columns = infer(flat.headers, flat.rows);
    rows = flat.rows;
    notes.push('Months or years across the top were turned into a timeline.');
  }
  for (const c of columns) if (c.ambiguous) notes.push(`Dates in “${c.name}” were read as ${c.mdy ? 'month/day' : 'day/month'}/year.`);
  // Clean the loose ends: anything unreadable counts as blank.
  return { name, n: rows.length, columns, notes };
}
