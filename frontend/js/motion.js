/* Motion for every page (styles in css/motion.css). Small and purposeful; with reduced motion none of it runs.
   - Opening a client or hospital from its list: its name grows into the new page's title (View Transitions).
   - The back arrow slides the page away to the right and the page it opens comes in from the left.
   - Primary buttons send a soft ripple out from where they were pressed. */
import '../css/motion.css';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const GLIDE = 'cubic-bezier(.2, .8, .2, 1)';
const modified = (e) => e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey;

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
  sharedTitle(view);
  backSlide(view);
  ripples();
}
