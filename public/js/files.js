// Reads Excel, CSV and PDF files inside the browser. Files are never uploaded.
import * as XLSX from '/vendor/xlsx/xlsx.mjs';
import { extractRows, parseNumber } from './tables.js';
import { pagesToTables } from './pdf-table.js';

const MAX_MB = 50;

export async function readFile(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (!['xlsx', 'xls', 'xlsm', 'csv', 'pdf'].includes(ext)) throw new Error('Please choose an Excel, CSV or PDF file.');
  if (file.size > MAX_MB * 1048576) throw new Error(`This file is over ${MAX_MB} MB. Please try a smaller one.`);
  if (!file.size) throw new Error('This file is empty.');
  const data = await file.arrayBuffer();
  const sheets = ext === 'pdf' ? await readPdf(data) : readBook(data, ext === 'csv');
  if (!sheets.length) throw new Error(ext === 'pdf'
    ? 'No table found in this PDF. Scanned pages (photos) can’t be read. Try the Excel or CSV version.'
    : 'No data found in this file.');
  return { name: file.name, sheets };
}

function readBook(data, csv) {
  let book;
  try {
    if (csv) {
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(data); } catch { text = new TextDecoder('windows-1252').decode(data); }
      book = XLSX.read(text, { type: 'string', raw: true });
    } else book = XLSX.read(data, { cellDates: true });
  } catch (e) {
    throw new Error(/password|encrypt/i.test(e.message) ? 'This file has a password. Remove it in Excel, then try again.' : 'This file could not be opened. It may be damaged.');
  }
  return book.SheetNames.map((name) => {
    const ws = book.Sheets[name];
    const get = (raw) => XLSX.utils.sheet_to_json(ws, { header: 1, raw, defval: null, blankrows: true, UTC: true });
    const src = extractRows(get(true), get(false));
    return src && { name: csv ? 'Data' : name, src };
  }).filter(Boolean);
}

async function readPdf(data) {
  const pdfjs = await import('/vendor/pdf/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdf/pdf.worker.min.mjs';
  let doc;
  try { doc = await pdfjs.getDocument({ data }).promise; } catch (e) {
    throw new Error(e.name === 'PasswordException' ? 'This PDF has a password. Remove it, then try again.' : 'This PDF could not be opened. It may be damaged.');
  }
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const { items } = await (await doc.getPage(p)).getTextContent();
    pages.push(items.filter((i) => i.str).map((i) => ({ text: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: i.height || Math.abs(i.transform[3]) || 10 })));
  }
  const tables = pagesToTables(pages);
  return tables.map((t, i) => ({ name: tables.length > 1 ? `Table ${i + 1}` : 'Table', src: extractRows(t) })).filter((s) => s.src);
}

export function saveExcel(table, name) {
  const rows = [table.columns.map((c) => c.name)];
  for (let i = 0; i < table.n; i++) rows.push(table.columns.map((c) => (c.type === 'date' && c.values[i] != null ? new Date(c.values[i]) : c.values[i])));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows, { UTC: true, cellDates: true }), 'Clean data');
  XLSX.writeFile(book, `${name.replace(/\.[^.]+$/, '')} - clean.xlsx`);
}

/** Saves a sheet made on the website. Numbers are stored as numbers so Excel can add them up. */
export function saveRows(headers, rows, name) {
  const cell = (v) => { const n = /^[-+]?[\d,.]+$/.test(v) ? parseNumber(v) : null; return n ?? (v || null); };
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([headers, ...rows.map((r) => r.map(cell))]), 'Sheet1');
  XLSX.writeFile(book, `${(name || 'My sheet').replace(/[\\/:*?"<>|]/g, ' ').trim() || 'My sheet'}.xlsx`);
}
