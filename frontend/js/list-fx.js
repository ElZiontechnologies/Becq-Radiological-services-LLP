/* The look shared by Client Dashboard, Equipment Register and ULR (css/lists.css): the router marks those pages,
   and a soft light follows the pointer along a table row. Decoration only; with reduced motion it does nothing. */
import '../css/lists.css';
import '../css/glass.css';

/** Pages, by route key, that use the shared list look. */
const LIST_PAGES = new Set(['client-dashboard', 'equipment-register', 'service']);

/** Called on every route change. Every page sits in the frosted-glass scene (css/glass.css): sidebar, top bar and panels. */
export const markListPage = (view, key) => {
  view.classList.toggle('vx', LIST_PAGES.has(key));
  view.classList.add('glass');
  view.closest('.shell')?.classList.add('glass-shell');
};

/** Wire once: the row light reads --mx/--my (viewport pixels) from the table under the pointer. */
export function listFx(view) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let frame = 0;
  let last;
  view.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    last = event;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const table = last.target.closest && last.target.closest('.vx .tbl');
      if (!table) return;
      table.style.setProperty('--mx', `${last.clientX}px`);
      table.style.setProperty('--my', `${last.clientY}px`);
    });
  });
}
