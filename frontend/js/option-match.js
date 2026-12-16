/* Which dropdown options match what was typed (used by select-pop.js and combo.js). Kept apart, with no page or CSS, so the
   tests can load it. */

/** Lower case, accents and extra spaces gone, so "Ct  scan" finds "CT Scan". */
export const fold = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * The options (each { index, text }) that match the query: every word of it somewhere in the text. Those whose text
 * starts with the query come first, then those with a word starting with it, then the rest, each in list order.
 */
export function matchOptions(options, query) {
  const q = fold(query);
  if (!q) return options.slice();
  const words = q.split(' ');
  const rank = (t) => (t.startsWith(q) ? 0 : (` ${t}`).includes(` ${words[0]}`) ? 1 : 2);
  return options
    .map((o, order) => ({ o, t: fold(o.text), order }))
    .filter(({ t }) => words.every((w) => t.includes(w)))
    .sort((a, b) => rank(a.t) - rank(b.t) || a.order - b.order)
    .map(({ o }) => o);
}
