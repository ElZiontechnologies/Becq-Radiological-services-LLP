/* Kept free of the page (no document) so it can be tested with node --test. */

/**
 * Reads pasted cells or CSV. The heading row decides the separator: tab, then semicolon (as Excel writes CSV in many
 * countries), then comma. Quoted cells may hold separators, line breaks and doubled quotes.
 */
export function parseCells(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const head = clean.split('\n', 1)[0];
  const separator = head.includes('\t') ? '\t' : head.includes(';') ? ';' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === separator) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  row.push(cell);
  rows.push(row);
  const filled = rows.filter((r) => r.some((c) => c.trim() !== ''));
  const heads = (filled.shift() || []).map((h) => h.trim());
  return filled.map((r) => Object.fromEntries(heads.map((h, i) => [h, (r[i] || '').trim()]).filter(([h]) => h)));
}
