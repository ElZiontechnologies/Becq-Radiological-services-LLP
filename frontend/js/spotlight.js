/* Spotlight look for search bars (css/spotlight.css): the "blob" filter that melts pills together, a placeholder that
   blurs from one text to the next, and, on the list pages, filters that slide out from behind the search pill.
   Sizes stay as they were; with reduced motion nothing moves. */
import '../css/spotlight.css';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const NS = 'http://www.w3.org/2000/svg';

/** Adds the SVG filter #sp-blob to the page once: blur, then a sharp alpha cut, so shapes that touch merge like liquid. */
export function blobFilter() {
  if (document.getElementById('sp-blob')) return;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'sp-defs');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  const filter = document.createElementNS(NS, 'filter');
  filter.id = 'sp-blob';
  const blur = document.createElementNS(NS, 'feGaussianBlur');
  blur.setAttribute('stdDeviation', '10');
  blur.setAttribute('in', 'SourceGraphic');
  const matrix = document.createElementNS(NS, 'feColorMatrix');
  matrix.setAttribute('values', '1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -9');
  matrix.setAttribute('result', 'blob');
  const blend = document.createElementNS(NS, 'feBlend');
  blend.setAttribute('in', 'SourceGraphic');
  blend.setAttribute('in2', 'blob');
  filter.append(blur, matrix, blend);
  svg.append(filter);
  document.body.append(svg);
}

/** Changes the placeholder text: the old one leaves, the new one rises in out of a blur. */
export function morphPlaceholder(node, text) {
  if (!node || node.textContent === text) return;
  node.textContent = text;
  if (calm()) return;
  node.animate([{ opacity: 0, transform: 'translateY(8px)', filter: 'blur(5px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
    { duration: 220, easing: 'ease-out' });
}

/* ---------- List pages: the filter row ---------- */

const CONTROLS = ':scope > :not(.grow)';
/** What the search placeholder says while a control beside it is hovered. */
function nameOf(control) {
  const select = control.matches('select') ? control : control.querySelector('select');
  if (select) return select.selectedOptions[0]?.textContent.trim() || select.getAttribute('aria-label') || '';
  const hovered = control.querySelector('button:hover, a:hover');
  return (hovered || control).textContent.replace(/\s+/g, ' ').trim();
}

/** Turns a page's filter row into the Spotlight row: a placeholder that can change, and controls that slide out. */
function enhance(row) {
  const grow = row.querySelector(':scope > .grow');
  const input = grow && grow.querySelector('input');
  if (!input || row.dataset.sp) return;
  row.dataset.sp = '1';
  row.classList.add('sp-filters');
  const ph = document.createElement('span');
  ph.className = 'sp-ph';
  ph.setAttribute('aria-hidden', 'true');
  const text = input.getAttribute('placeholder') || 'Search';
  ph.textContent = text;
  ph.dataset.base = text;
  if (!input.getAttribute('aria-label')) input.setAttribute('aria-label', text);
  input.setAttribute('placeholder', ' ');
  grow.append(ph);

  row.addEventListener('pointerover', (event) => {
    const control = event.target.closest('.sp-filters > :not(.grow)');
    if (control) morphPlaceholder(ph, nameOf(control) || ph.dataset.base);
  });
  row.addEventListener('pointerleave', () => morphPlaceholder(ph, ph.dataset.base));

  if (calm()) return;
  // Each control on the search pill's line starts tucked behind the pill and springs out to its place.
  blobFilter();
  const pill = grow.getBoundingClientRect();
  const items = [...row.querySelectorAll(CONTROLS)].filter((item) => Math.abs(item.getBoundingClientRect().top - pill.top) < 8);
  if (!items.length) return;
  items.forEach((item, i) => {
    item.style.setProperty('--sp-dx', `${Math.round(pill.right - item.getBoundingClientRect().right)}px`);
    item.style.setProperty('--sp-i', String(i));
  });
  row.classList.add('sp-enter');
  setTimeout(() => {
    row.classList.remove('sp-enter');
    items.forEach((item) => { item.style.removeProperty('--sp-dx'); item.style.removeProperty('--sp-i'); });
  }, 900 + items.length * 60);
}

/** Wire once: every filter row that appears on a list page gets the Spotlight treatment. */
export function spotlightFilters(view) {
  const scan = () => view.querySelectorAll('.vx .filters:not([data-sp])').forEach(enhance);
  new MutationObserver(scan).observe(view, { childList: true, subtree: true });
  scan();
}
