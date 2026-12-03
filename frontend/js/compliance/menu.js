// The three-dot menu on table rows.

/** items: HTML of the buttons shown when the menu opens. */
export const rowMenu = (items) => `<details class="co-menu"><summary aria-label="More actions" title="More actions">⋮</summary><div class="co-menu-list">${items}</div></details>`;

const closeAll = (except) => document.querySelectorAll('.co-menu[open]').forEach((m) => { if (m !== except) m.open = false; });

// The list floats over the page, so the scrolling table can't cut it off.
document.addEventListener('toggle', (e) => {
  const menu = e.target;
  if (!menu.classList || !menu.classList.contains('co-menu') || !menu.open) return;
  closeAll(menu);
  const list = menu.querySelector('.co-menu-list');
  const at = menu.getBoundingClientRect();
  const below = at.bottom + 4 + list.offsetHeight <= window.innerHeight;
  list.style.top = `${below ? at.bottom + 4 : at.top - 4 - list.offsetHeight}px`;
  list.style.left = `${Math.max(8, at.right - list.offsetWidth)}px`;
}, true);

document.addEventListener('click', (e) => {
  const inside = e.target.closest('.co-menu');
  closeAll(e.target.closest('.co-menu-list') ? null : inside);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(null); });
document.addEventListener('scroll', () => closeAll(null), true);
window.addEventListener('resize', () => closeAll(null));
