/**
 * Which page numbers a pager shows. Pages come in blocks of BLOCK (1–7, 8–14, 15–21 …); the pager shows one block,
 * plus the first and the last page, with a '…' button for each run it skips (1 … 8 9 10 11 12 13 14 … 20). Pressing
 * a '…' shows the block before or after, without leaving the page you are on. (The arrows either side of the row step one page: core.js.)
 * Kept apart from core.js, which needs a page, so the tests can load it.
 */
export const BLOCK = 7;

const whole = (n, low) => (Number.isFinite(n) ? Math.max(low, Math.floor(n)) : low);

/** The block a page sits in, kept inside the list. The last page is always on show, so a block of just that page is folded into the one before. */
export function blockOf(page, pages) {
  const total = whole(pages, 1);
  const top = Math.floor((Math.max(1, total - 1) - 1) / BLOCK);
  return Math.min(top, Math.floor((Math.min(whole(page, 1), total) - 1) / BLOCK));
}

/**
 * What one block shows: its numbers from start to end, whether 1 and the last page stand apart, and the block each
 * '…' button leads to (null when there is none).
 */
export function pageWindow(block, pages) {
  const total = whole(pages, 1);
  const top = blockOf(total, total);
  const b = Math.min(top, whole(block, 0));
  const start = b * BLOCK + 1;
  const end = Math.min(total, start + BLOCK - 1);
  return {
    block: b, start, end,
    first: start > 1,
    last: end < total,
    before: start > 2 ? b - 1 : null,
    after: end < total - 1 ? b + 1 : null
  };
}

/** The row as a list: page numbers, and { gap, block } for each '…' button. */
export function pageNumbers(page, pages, block = blockOf(page, pages)) {
  const total = whole(pages, 1);
  const w = pageWindow(block, total);
  const row = [];
  if (w.first) row.push(1);
  if (w.before !== null) row.push({ gap: 'before', block: w.before });
  for (let n = w.start; n <= w.end; n++) row.push(n);
  if (w.after !== null) row.push({ gap: 'after', block: w.after });
  if (w.last) row.push(total);
  return row;
}
