// Rebuilds tables from the loose words in a PDF, using their positions on the page.

function toRows(items) {
  const words = items.filter((w) => w.text.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const w of words) {
    const line = lines.at(-1);
    if (line && Math.abs(line.y - w.y) <= Math.max(2, w.h * 0.45)) line.words.push(w);
    else lines.push({ y: w.y, words: [w] });
  }
  return lines.map(({ words: ws }) => {
    ws.sort((a, b) => a.x - b.x);
    const cells = [];
    for (const w of ws) {
      const last = cells.at(-1), gap = last ? w.x - last.x1 : Infinity;
      if (last && gap < w.h * 0.75) {
        last.text += (gap > w.h * 0.12 ? ' ' : '') + w.text.trim();
        last.x1 = Math.max(last.x1, w.x + w.w);
      } else cells.push({ x0: w.x, x1: w.x + w.w, text: w.text.trim() });
    }
    return cells;
  });
}

/** pages: [[{text,x,y,w,h}]] → list of tables, each a list of rows of text. */
export function pagesToTables(pages) {
  const rows = pages.flatMap((p) => toRows(p));
  const counts = new Map();
  rows.forEach((r) => { if (r.length >= 2) counts.set(r.length, (counts.get(r.length) || 0) + 1); });
  const taken = new Set(), tables = [];
  for (const [k, n] of [...counts].sort((a, b) => b[1] * b[0] - a[1] * a[0])) {
    if (n < 3) continue;
    const full = rows.map((r, i) => i).filter((i) => rows[i].length === k && !taken.has(i));
    if (full.length < 3) continue;
    const first = full[0], last = full.at(-1);
    const spans = Array.from({ length: k }, (_, c) => ({
      x0: Math.min(...full.map((i) => rows[i][c].x0)), x1: Math.max(...full.map((i) => rows[i][c].x1)),
    }));
    const head = rows[first].map((c) => c.text).join('|');
    const out = [];
    for (let i = first; i <= last + 1 && i < rows.length; i++) {
      const r = rows[i];
      if (taken.has(i) || r.length < 2 || r.length > k) continue;
      const line = Array(k).fill('');
      if (r.length === k) r.forEach((c, j) => { line[j] = c.text; });
      else for (const c of r) { // some cells are blank: match by position
        let best = 0, score = -Infinity;
        spans.forEach((s, j) => {
          const overlap = Math.min(s.x1, c.x1) - Math.max(s.x0, c.x0);
          if (overlap > score) { score = overlap; best = j; }
        });
        line[best] = line[best] ? `${line[best]} ${c.text}` : c.text;
      }
      taken.add(i);
      if (i !== first && line.join('|') === head) continue; // heading repeated on each page
      out.push(line);
    }
    tables.push(out);
  }
  return tables;
}
