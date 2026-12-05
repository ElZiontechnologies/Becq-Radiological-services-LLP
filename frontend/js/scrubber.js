/* A row scrubber beside a long table (styles in css/scrubber.css), after the 21st "chapter scrubber".
   A short rail of ticks sits in the page margin at the table's right: one tick per row (per row of cards in a card
   grid), and at most MAX_TICKS, a tick then standing for a few rows. The ticks of the rows in view
   are green. Under the pointer the ticks swell in a soft wave and a small card shows that row; a click (or Enter)
   scrolls the table to it. Arrow keys, Home and End walk the rail.

   Only when the table scrolls, and only on a laptop with a mouse. With reduced motion the wave is instant.
   Plain DOM, no framework: one value follows the pointer, one the strength, and every tick reads its rise from them. */
import '../css/scrubber.css';

const REST = 12;      // tick length at rest, px
const PEAK = 44;      // tick length at the crest of the wave, px
const RADIUS = 4;     // how far the wave reaches, in rows
const ROW = 10;       // row height of the rail, px (less when the table has many rows)
const MAX_TICKS = 20; // the rail never gets longer than this many ticks
const CARD_RIGHT = PEAK + 16;

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const roomy = () => matchMedia('(hover: hover) and (pointer: fine) and (min-width: 1024px)').matches;
/** 1 at the crest, 0 beyond the radius, with no seam at either end. */
const bump = (d, r) => (d >= r ? 0 : 0.5 * (1 + Math.cos(Math.PI * (d / r))));
const words = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

/** A table's rows, or a card list's cards (the hospital cards of the Equipment Register). */
const ITEMS = 'tbody > tr, .hcard';

/**
 * What the card says for a row: its first cell as the title, the next two (when filled) under it. For a hospital
 * card: its name, then its place and machine count.
 */
function summary(tr) {
  if (!tr.cells) {
    const count = [...tr.querySelectorAll('.hcard-foot > *')].map(words).join(' ');
    return { title: words(tr.querySelector('.hcard-name')), sub: [words(tr.querySelector('.hcard-place')), count].filter(Boolean).join(' · ') };
  }
  const [first, ...rest] = [...tr.cells];
  return {
    title: words(first && (first.querySelector('b') || first)),
    sub: rest.slice(0, 2).map(words).filter((t) => t && t !== '–').join(' · ')
  };
}

/** How many cards sit side by side in a card grid; 1 for a table. */
function across(wrap, first) {
  if (first.cells) return 1;
  const grid = first.parentElement;
  return Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length);
}

function rail(wrap) {
  const host = wrap.closest('.wide-list');
  const items = [...wrap.querySelectorAll(ITEMS)];
  const noun = items[0].cells ? 'Row' : 'Hospital';
  // The rail stays short: one tick per row of cards, and never more than MAX_TICKS (a tick then stands for a few rows).
  const per = Math.max(across(wrap, items[0]), Math.ceil(items.length / MAX_TICKS));
  const groups = [];
  for (let i = 0; i < items.length; i += per) groups.push(items.slice(i, i + per));
  const rows = groups.map((g) => g[0]);
  const n = groups.length;
  /** "Hospitals 5–8 of 50", or "Row 3 of 12" when a tick is a single item. */
  const range = (i) => {
    const from = i * per + 1;
    const to = from + groups[i].length - 1;
    return from === to ? `${noun} ${from} of ${items.length}` : `${noun}s ${from}–${to} of ${items.length}`;
  };
  const about = (i) => {
    const one = summary(rows[i]);
    if (groups[i].length === 1) return one;
    return { title: one.title, sub: groups[i].slice(1).map((el) => summary(el).title).filter(Boolean).join(' · ') };
  };
  const box = document.createElement('div');
  box.className = 'scrub';
  box.hidden = true;
  const list = document.createElement('div');
  list.className = 'scrub-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Jump to a row');
  list.setAttribute('aria-orientation', 'vertical');
  const buttons = rows.map((tr, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'scrub-row';
    b.setAttribute('role', 'option');
    b.setAttribute('aria-label', `${range(i)}: ${summary(tr).title}`);
    b.tabIndex = i === 0 ? 0 : -1;
    b.append(document.createElement('i'));
    return b;
  });
  const ticks = buttons.map((b) => b.firstChild);
  list.append(...buttons);
  const card = document.createElement('div');
  card.className = 'scrub-card';
  card.setAttribute('aria-hidden', 'true');
  card.innerHTML = '<small></small><b></b><p></p>';
  card.style.setProperty('--right', `${CARD_RIGHT}px`);
  box.append(list, card);
  host.append(box);

  // ---- Motion: p follows the pointer (in rows), s is how strongly the wave is up (0..1) ----
  let p = 0; let s = 0; let toP = 0; let toS = 0; let frame = 0; let then = 0;
  let active = -1; let focused = null; let hovering = false; let rowH = ROW;
  let seen = new Array(n).fill(false);

  const paint = () => {
    for (let i = 0; i < n; i += 1) {
      const rise = s * bump(Math.abs(i - p), RADIUS);
      const base = seen[i] ? 0.6 : 0.22;
      const t = ticks[i].style;
      t.width = `${REST + rise * (PEAK - REST)}px`;
      t.opacity = String(base + rise * (1 - base));
      t.transform = `scaleY(${1 + rise * 0.4})`;
    }
    const h = card.offsetHeight;
    const top = clamp((p + 0.5) * rowH, h / 2, Math.max(h / 2, n * rowH - h / 2)) - h / 2;
    card.style.top = `${top}px`;
    card.style.opacity = String(s);
    card.style.transform = `translateX(${(1 - s) * 6}px) scale(${0.97 + 0.03 * s})`;
  };
  const step = (now) => {
    const dt = Math.min(0.05, (now - then) / 1000 || 0.016);
    then = now;
    if (still()) { p = toP; s = toS; } else {
      p += (toP - p) * (1 - Math.exp(-dt * 30));
      s += (toS - s) * (1 - Math.exp(-dt * 13));
    }
    const settled = Math.abs(toP - p) < 0.002 && Math.abs(toS - s) < 0.002;
    if (settled) { p = toP; s = toS; }
    paint();
    frame = settled ? 0 : requestAnimationFrame(step);
  };
  const kick = () => { if (!frame) { then = performance.now(); frame = requestAnimationFrame(step); } };

  const show = (i) => {
    if (i === active) return;
    active = i;
    const { title, sub } = about(i);
    card.children[0].textContent = range(i);
    card.children[1].textContent = title;
    card.children[2].textContent = sub;
    card.children[2].hidden = !sub;
  };
  const engage = (row, i) => { toP = row; toS = 1; show(clamp(i, 0, n - 1)); kick(); };
  const release = () => { toS = 0; kick(); };

  // ---- Which rows are in view: their ticks turn green ----
  const head = wrap.querySelector('thead');
  const look = () => {
    const r = wrap.getBoundingClientRect();
    const top = r.top + (head ? head.offsetHeight : 0) + 4;
    seen = groups.map((g) => g.some((tr) => { const b = tr.getBoundingClientRect(); return b.bottom > top && b.top < r.bottom - 4; }));
    buttons.forEach((b, i) => b.classList.toggle('seen', seen[i]));
    paint();
  };
  let looking = 0;
  const onScroll = () => { if (!looking) looking = requestAnimationFrame(() => { looking = 0; look(); }); };
  wrap.addEventListener('scroll', onScroll, { passive: true });

  // ---- Size and place: centred on the table, shown only while the table scrolls ----
  const fit = () => {
    box.hidden = !(roomy() && n > 1 && wrap.scrollHeight > wrap.clientHeight + 2);
    // The rail stands in for the plain up-and-down scrollbar while it shows.
    wrap.classList.toggle('scrub-on', !box.hidden);
    if (box.hidden) return;
    rowH = clamp(Math.floor((wrap.clientHeight - 24) / n), 5, ROW);
    box.style.setProperty('--row', `${rowH}px`);
    box.style.top = `${wrap.offsetTop + Math.max(0, (wrap.offsetHeight - n * rowH) / 2)}px`;
    look();
  };
  const sizes = new ResizeObserver(fit);
  sizes.observe(wrap);
  // What it holds can grow or shrink inside a box that keeps its size (cards laying out their chips).
  if (wrap.firstElementChild) sizes.observe(wrap.firstElementChild);
  fit();

  // ---- Pointer, focus and keys ----
  list.addEventListener('pointermove', (e) => {
    const row = (e.clientY - list.getBoundingClientRect().top) / rowH - 0.5;
    hovering = true;
    engage(clamp(row, -0.5, n - 0.5), Math.round(row));
  });
  list.addEventListener('pointerleave', () => {
    hovering = false;
    if (focused !== null) { toP = focused; kick(); } else release();
  });
  buttons.forEach((b, i) => {
    b.addEventListener('focus', () => {
      focused = i;
      buttons.forEach((x, j) => { x.tabIndex = j === i ? 0 : -1; });
      engage(i, i);
    });
    b.addEventListener('click', () => go(i));
  });
  list.addEventListener('focusout', (e) => {
    if (list.contains(e.relatedTarget)) return;
    focused = null;
    if (!hovering) release();
  });
  list.addEventListener('keydown', (e) => {
    const at = focused ?? Math.max(active, 0);
    const to = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: n - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    buttons[clamp(to, 0, n - 1)].focus();
  });

  /** Scrolls the table so the row sits just under the column names, and lights it for a moment. */
  function go(i) {
    const tr = rows[i];
    const top = wrap.scrollTop + tr.getBoundingClientRect().top - wrap.getBoundingClientRect().top - (head ? head.offsetHeight : 0);
    wrap.scrollTo({ top, behavior: still() ? 'auto' : 'smooth' });
    tr.classList.remove('scrub-flash');
    void tr.offsetWidth;
    tr.classList.add('scrub-flash');
    setTimeout(() => tr.classList.remove('scrub-flash'), 1400);
  }

  return {
    wrap,
    fit,
    remove() {
      sizes.disconnect();
      wrap.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
      wrap.classList.remove('scrub-on');
      box.remove();
    }
  };
}

/** Wire once, with the page area: the first big table on the page gets a rail, rebuilt whenever the table is redrawn. */
export function scrubber(view) {
  let current = null;
  let queued = false;
  const check = () => {
    queued = false;
    const wrap = view.querySelector('.wide-list .tbl-wrap, .wide-list .card-scroll');
    if (current && current.wrap === wrap && wrap.isConnected) return;
    if (current) current.remove();
    current = wrap && wrap.querySelector(ITEMS) ? rail(wrap) : null;
  };
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(check); } })
    .observe(view, { childList: true, subtree: true });
  addEventListener('resize', () => current && current.fit());
}
