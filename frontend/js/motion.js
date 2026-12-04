/* Motion for every page (styles in css/motion.css). Decoration only: with reduced motion none of it runs.
   - Lists: rows (and hospital cards) rise in one after another when a list opens; when it is drawn again (search,
     filter, another page) the rows that stay glide to their new places and new ones fade in.
   - Hospital cards tilt toward the pointer, the faint initials drift, the chips spread and the machine count rolls up.
   - Opening a client or hospital from its list: its name grows into the new page's title (View Transitions).
   - The back arrow slides the page away to the right and the page it opens comes in from the left.
   - Primary buttons send a soft ripple out from where they were pressed. */
import '../css/motion.css';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const SPRING = 'cubic-bezier(.34, 1.3, .64, 1)';
const GLIDE = 'cubic-bezier(.2, .8, .2, 1)';
const modified = (e) => e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey;

/* ---------- Lists: rise in, then glide on every redraw ---------- */

/** The groups that animate, and how to tell their items apart between two drawings. */
const GROUPS = [
  { items: '.tbl tbody > tr', key: (tr) => tr.dataset.clientId || tr.dataset.id || (tr.cells[0] && tr.cells[0].textContent.trim()) },
  { items: '.hcards > .hcard', key: (card) => (card.querySelector('.hcard-go') || {}).hash || '' }
];
const seen = new WeakSet();
const places = new WeakMap(); // list box -> Map(key -> top, relative to the box)

function animateGroup(items, key) {
  const box = items[0].closest('[data-list]') || items[0].parentElement.parentElement;
  const top = box.getBoundingClientRect().top;
  const now = new Map(items.map((el) => [key(el), el.getBoundingClientRect().top - top]));
  const before = places.get(box);
  places.set(box, now);
  if (!before) {
    // First time: one after another from the top, slightly blurred and sliding up.
    items.slice(0, 16).forEach((el, i) => el.animate(
      [{ opacity: 0, transform: 'translateY(14px)', filter: 'blur(6px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
      { duration: 520, delay: i * 45, easing: GLIDE, fill: 'backwards' }));
    return;
  }
  // Drawn again: what stays glides from where it was; what is new fades in.
  items.forEach((el, i) => {
    const was = before.get(key(el));
    if (was === undefined) {
      el.animate([{ opacity: 0, filter: 'blur(4px)' }, { opacity: 1, filter: 'blur(0)' }], { duration: 380, delay: Math.min(i, 10) * 25, easing: GLIDE, fill: 'backwards' });
    } else if (Math.abs(was - now.get(key(el))) > 1) {
      el.animate([{ transform: `translateY(${was - now.get(key(el))}px)` }, { transform: 'none' }], { duration: 520, easing: SPRING });
    }
  });
}

function watchLists(view) {
  new MutationObserver(() => {
    if (still()) return;
    for (const { items, key } of GROUPS) {
      const all = [...view.querySelectorAll(items)].filter((el) => !seen.has(el));
      if (!all.length) continue;
      all.forEach((el) => seen.add(el));
      // One group per list: rows of different tables are not compared.
      const byParent = new Map();
      all.forEach((el) => byParent.set(el.parentElement, [...(byParent.get(el.parentElement) || []), el]));
      byParent.forEach((group) => animateGroup(group, key));
    }
  }).observe(view, { childList: true, subtree: true });
}

/* ---------- Hospital cards: tilt, drifting initials, spreading chips, rolling count ---------- */

function rollCount(card) {
  const b = card.querySelector('.hcard-foot b');
  if (!b) return;
  const end = Number(b.dataset.n ?? (b.dataset.n = b.textContent));
  const start = performance.now();
  const tick = (now) => {
    const p = Math.min(1, (now - start) / 520);
    b.textContent = String(Math.round(end * (1 - (1 - p) ** 3)));
    if (p < 1 && b.isConnected) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function cardFx(view) {
  let card = null;
  const rest = (c) => { c.classList.remove('tilting'); ['--rx', '--ry', '--px', '--py'].forEach((p) => c.style.removeProperty(p)); };
  view.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || still()) return;
    const next = e.target.closest && e.target.closest('.hcard');
    if (next !== card) {
      if (card) rest(card);
      card = next;
      if (card) rollCount(card);
    }
    if (!card) return;
    const r = card.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    card.classList.add('tilting');
    card.style.setProperty('--rx', `${(-py * 6).toFixed(2)}deg`);
    card.style.setProperty('--ry', `${(px * 8).toFixed(2)}deg`);
    card.style.setProperty('--px', px.toFixed(3));
    card.style.setProperty('--py', py.toFixed(3));
  });
  view.addEventListener('pointerleave', () => { if (card) rest(card); card = null; });
}

/* ---------- Page changes ---------- */

/** Resolves when the page opened after `old` has drawn its content, or after `ms` at most. */
function nextPage(view, old, ms = 1200) {
  const ready = () => view.firstElementChild !== old && !view.querySelector('.skeleton');
  return new Promise((resolve) => {
    if (ready()) { resolve(); return; }
    const done = () => { observer.disconnect(); clearTimeout(timer); resolve(); };
    const observer = new MutationObserver(() => { if (ready()) done(); });
    const timer = setTimeout(done, ms);
    observer.observe(view, { childList: true, subtree: true });
  });
}

/** List -> record: the name grows into the new page's title. */
function sharedTitle(view) {
  if (!document.startViewTransition) return;
  view.addEventListener('click', (e) => {
    if (still() || modified(e) || e.target.closest('button, input, select, .row-act, .hchip, .cd-mail, [data-copy]')) return;
    const link = e.target.closest('a.cd-client, a.hcard-name, a.hcard-go');
    const row = !link && !(e.target.closest('a') || getSelection().toString()) && e.target.closest('tr[data-client-id]');
    const href = link ? link.getAttribute('href') : row && `#client-dashboard/${row.dataset.clientId}`;
    if (!href) return;
    const name = link ? (link.closest('.hcard') ? link.closest('.hcard').querySelector('.hcard-name') : link.querySelector('b'))
      : row.querySelector('.cd-client b');
    if (!name) return;
    e.preventDefault();
    e.stopPropagation();
    const old = view.firstElementChild;
    name.style.viewTransitionName = 'vt-title';
    let title = null;
    const t = document.startViewTransition(async () => {
      name.style.removeProperty('view-transition-name');
      location.hash = href;
      await nextPage(view, old);
      title = view.querySelector('.ph h2');
      if (title) title.style.viewTransitionName = 'vt-title';
    });
    t.finished.finally(() => { if (title) title.style.removeProperty('view-transition-name'); });
  }, true);
}

/** The back arrow: this page slides away to the right, the one it opens comes in from the left. */
function backSlide(view) {
  let back = false;
  view.addEventListener('click', (e) => {
    const a = e.target.closest('a.back-btn');
    if (!a || still() || modified(e)) return;
    e.preventDefault();
    const box = view.firstElementChild;
    const out = box.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateX(56px)', opacity: 0 }],
      { duration: 210, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' });
    out.finished.then(() => {
      back = true;
      location.hash = a.getAttribute('href');
      // Leaving was refused (unsaved changes): bring the page back.
      setTimeout(() => { if (view.firstElementChild === box) { back = false; out.cancel(); } }, 120);
    });
  });
  new MutationObserver((list) => {
    if (!back) return;
    const box = list.flatMap((m) => [...m.addedNodes]).find((n) => n.parentElement === view);
    if (!box) return;
    back = false;
    box.animate([{ transform: 'translateX(-40px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: GLIDE });
  }).observe(view, { childList: true });
}

/* ---------- Ripple on primary buttons ---------- */

function ripples() {
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest && e.target.closest('.btn.pri');
    if (!b || b.disabled || still()) return;
    const r = b.getBoundingClientRect();
    const dot = document.createElement('span');
    dot.className = 'ripple';
    dot.style.setProperty('--x', `${e.clientX - r.left}px`);
    dot.style.setProperty('--y', `${e.clientY - r.top}px`);
    dot.style.setProperty('--d', `${Math.hypot(Math.max(e.clientX - r.left, r.right - e.clientX), Math.max(e.clientY - r.top, r.bottom - e.clientY)) * 2}px`);
    b.append(dot);
    dot.addEventListener('animationend', () => dot.remove());
    setTimeout(() => dot.remove(), 900);
  });
}

/** Wire once, with the page area. */
export function motion(view) {
  watchLists(view);
  cardFx(view);
  sharedTitle(view);
  backSlide(view);
  ripples();
}
