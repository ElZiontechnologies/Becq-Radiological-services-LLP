/**
 * The page numbers a pager shows, however many pages there are: the first, the last, this page and SIBLINGS either
 * side, with '…' for each gap (1 … 4 5 6 … 20). Short lists show every page. The row stays SIBLINGS * 2 + 5 slots long
 * (1 2 3 4 5 … 20 near the start, 1 … 16 17 18 19 20 near the end) so the arrows do not jump.
 * Kept apart from core.js, which needs a page, so the tests can load it.
 */
const SIBLINGS = 1;

export function pageNumbers(page, pages) {
  const slots = SIBLINGS * 2 + 5;
  if (pages <= slots) return Array.from({ length: pages }, (_, i) => i + 1);
  const run = slots - 2; // numbers beside one end and its gap
  if (page <= run - SIBLINGS - 1) return [...Array.from({ length: run }, (_, i) => i + 1), '…', pages];
  if (page >= pages - run + SIBLINGS + 2) return [1, '…', ...Array.from({ length: run }, (_, i) => pages - run + 1 + i)];
  return [1, '…', ...Array.from({ length: SIBLINGS * 2 + 1 }, (_, i) => page - SIBLINGS + i), '…', pages];
}
