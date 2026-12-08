/**
 * The sign-in page's backdrop and entrance (css/login.css).
 *
 * The page carries a faint grid of small square dots in the app's green, with bundles of thin green lines rippling
 * slowly across two corners. The dots under the pointer turn dark green and grow. With reduced motion the lines
 * stand still.
 *
 * The text and the card come in with CSS animations, played again each time the page shows. The button at the top
 * right switches light and dark mode.
 */
import { currentTheme, toggleTheme } from './theme-mode.js';

const GAP = 22;        // dot pitch, CSS px
const DOT = 1.55;      // dot size, CSS px
const DOT_ALPHA = 0.058; // dot strength in light mode, scaled by the theme's --lx-dot-max
const LENS = 80;       // pointer reach, CSS px
let film = null;

/* The flowing line bundles: where each runs (fractions of the page), how much it waves and how fast it ripples. */
const WAVES = [
  { x0: -0.12, x1: 0.66, y: 0.84, tilt: -0.12, amp: 0.06, k: 2.1, lines: 16, gap: 8, speed: 0.045 },
  { x0: 0.4, x1: 1.12, y: 0.1, tilt: 0.05, amp: 0.05, k: 2.6, lines: 13, gap: 7, speed: -0.04 }
];

/** Called by js/app.js each time the sign-in page shows. */
export function startLoginScene() {
  const login = document.getElementById('login');
  const cv = document.getElementById('loginFilm');
  if (!login || !cv) return;
  wireTheme();
  prepareEntrance(login);
  // Play the entrance again.
  login.classList.remove('lx-in');
  void login.offsetWidth;
  login.classList.add('lx-in');
  if (!film) film = makeFilm(login, cv);
  film.start();
}

/* ---- The theme switch in the top right ---- */
const SUN = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>';
const MOON = '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>';
let themeWired = false;

function wireTheme() {
  const btn = document.getElementById('loginTheme');
  if (!btn) return;
  const paint = () => {
    const dark = currentTheme() === 'dark';
    const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${dark ? SUN : MOON}</svg>`;
  };
  paint();
  if (themeWired) return;
  themeWired = true;
  btn.addEventListener('click', () => { toggleTheme(); paint(); });
  document.addEventListener('themechange', paint);
}

/* ---- After a sign in: the watermark flies to the Dashboard ---- */

const MARK_SRC = '/images/logo-mark-hd.svg';
const FLY_MS = 1400;

/**
 * Called by js/app.js once a sign in succeeds, with `open` showing the app. The card's turning watermark lifts off,
 * opens the app, and flies across to the Dashboard's greeting card, where the same mark sits as a faint white
 * watermark: it turns upright on the way, glows, turns white and fades into that one. If the Dashboard does not
 * show (another page opens), the mark just fades out; with reduced motion the app simply opens.
 */
export async function flyMarkHome(open) {
  const card = document.querySelector('#login .lx-card');
  if (!card || matchMedia('(prefers-reduced-motion: reduce)').matches) { open(); return; }

  // Where the watermark is now: css/login.css puts it at right -26%, bottom -14%, 92% of the card's width, square.
  const c = card.getBoundingClientRect();
  const mark = getComputedStyle(card, '::after');
  const size = c.width * 0.92;
  const fromX = c.right + c.width * 0.26 - size / 2;
  const fromY = c.bottom + c.height * 0.14 - size / 2;
  const turn = parseFloat(mark.rotate) || 0;
  const startOpacity = parseFloat(mark.opacity) || 0.3;

  const flyer = document.createElement('img');
  flyer.src = MARK_SRC;
  flyer.alt = '';
  flyer.className = 'lx-flyer';
  flyer.setAttribute('aria-hidden', 'true');
  flyer.style.setProperty('width', `${size}px`);
  flyer.style.setProperty('height', `${size}px`);
  const at = (x, y, deg, scale) => `translate(${x - size / 2}px, ${y - size / 2}px) rotate(${deg}deg) scale(${scale})`;
  flyer.style.setProperty('transform', at(fromX, fromY, turn, 1));
  flyer.style.setProperty('opacity', String(startOpacity));
  document.body.append(flyer);
  card.classList.add('lx-lift');

  open();
  const target = await waitFor('#view .dash-logo', 2000);
  card.classList.remove('lx-lift');

  if (!target) {
    const out = flyer.animate([{ opacity: startOpacity }, { opacity: 0, transform: at(fromX, fromY, turn + 90, 0.6) }],
      { duration: 500, easing: 'ease-in', fill: 'forwards' });
    out.onfinish = () => flyer.remove();
    return;
  }

  // The Dashboard settles as its numbers load (the greeting card narrows when the BECQ cards arrive, and parts are
  // drawn again), so the flight looks the Dashboard's mark up afresh every frame and steers to wherever it is now.
  const baseOpacity = parseFloat(getComputedStyle(target).opacity) || 0.14;
  // Keep turning the way it turned on the card, and land upright, one extra turn on the way.
  const end = Math.ceil(turn / 360) * 360 + 360;
  const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const start = performance.now();
  let landed = target;

  const frame = (now) => {
    const u = clamp01((now - start) / FLY_MS);
    const p = ease(u);
    const goal = document.querySelector('#view .dash-logo');
    if (goal) landed = goal;
    // Someone left the Dashboard mid-flight: nowhere to land, so the mark just goes.
    if (!landed.isConnected) { flyer.remove(); return; }
    const t = landed.getBoundingClientRect();
    const toX = t.left + t.width / 2;
    const toY = t.top + t.height / 2;
    const toScale = (t.width || size * 0.6) / size;
    // A gentle arc: a curve through a point above the straight line between the two marks.
    const cx = (fromX + toX) / 2;
    const cy = Math.min(fromY, toY) - 80;
    const x = (1 - p) ** 2 * fromX + 2 * (1 - p) * p * cx + p * p * toX;
    const y = (1 - p) ** 2 * fromY + 2 * (1 - p) * p * cy + p * p * toY;
    const scale = (1 + (toScale - 1) * p) * (1 + 0.08 * Math.sin(Math.PI * p));
    // Brighter in flight, then fades into the Dashboard's own mark; green turning white on the way in.
    const opacity = u < 0.2 ? startOpacity + (0.9 - startOpacity) * (u / 0.2) : u < 0.7 ? 0.9 : 0.9 * (1 - (u - 0.7) / 0.3);
    const white = clamp01((p - 0.5) / 0.4);
    const glow = 26 * Math.sin(Math.PI * u);
    flyer.style.setProperty('transform', at(x, y, turn + (end - turn) * p, scale));
    flyer.style.setProperty('opacity', String(opacity));
    flyer.style.setProperty('filter',
      `brightness(${1 - white}) invert(${white}) drop-shadow(0 0 ${glow}px rgb(34 176 127 / ${0.6 * (1 - white)}))`);
    // The Dashboard's mark waits hidden, then fades in under the arriving one.
    landed.style.setProperty('opacity', String(u < 0.72 ? 0 : baseOpacity * ((u - 0.72) / 0.28)));
    if (u < 1) { requestAnimationFrame(frame); return; }
    flyer.remove();
    landed.style.removeProperty('opacity');
  };
  requestAnimationFrame(frame);
}

/** The first element matching `selector`, checked every frame for up to `ms`; null if it never shows. */
function waitFor(selector, ms) {
  const until = performance.now() + ms;
  return new Promise((resolve) => {
    const look = () => {
      const el = document.querySelector(selector);
      if (el && el.getBoundingClientRect().width) resolve(el);
      else if (performance.now() > until) resolve(null);
      else setTimeout(look, 16);
    };
    look();
  });
}

/* ---- The entrance (css/login.css) ---- */

/**
 * Once: split the headline into letters, kept in whole-word groups so a word never breaks across lines, each letter
 * numbered (--i) for its delay; screen readers get the headline as one label. Number the card's rows (.lx-st, --i).
 */
function prepareEntrance(login) {
  if (login.dataset.lxReady) return;
  login.dataset.lxReady = '1';
  const title = login.querySelector('.lx-title');
  if (title) {
    const lines = [...title.querySelectorAll('.ln > span')].map((s) => s.textContent.trim());
    title.setAttribute('aria-label', lines.join(' '));
    let i = 0;
    for (const line of title.querySelectorAll('.ln > span')) {
      const words = line.textContent.split(' ');
      line.textContent = '';
      line.setAttribute('aria-hidden', 'true');
      words.forEach((word, n) => {
        if (n) line.append(' ');
        const w = document.createElement('span');
        w.className = 'w';
        for (const c of word) {
          const ch = document.createElement('span');
          ch.className = 'ch';
          ch.textContent = c;
          ch.style.setProperty('--i', String(i++));
          w.append(ch);
        }
        line.append(w);
      });
    }
  }
  // Not the error line: it is hidden while empty, so an entrance would never run and leave it invisible.
  const rows = login.querySelectorAll('.lx-card > h2, .lx-card > .sub, #loginForm > :not(.err), .lx-card > .box-foot');
  rows.forEach((row, n) => {
    row.classList.add('lx-st');
    row.style.setProperty('--i', String(n));
  });
}

/* ---- The film ---- */

function makeFilm(login, cv) {
  const ctx = cv.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let W = 0;
  let H = 0;
  let xs = new Float32Array(0);
  let ys = new Float32Array(0);
  let n = 0;
  let frame = 0;
  let last = 0;
  let t = 0;
  let px = -1e4;
  let py = -1e4;
  // The dot colour and its strength come from css/login.css, so they follow light and dark mode.
  let ink = '18, 133, 92';
  let peak = 0.62;
  let hot = '15, 111, 77';
  function readColours() {
    const s = getComputedStyle(login);
    const rgb = s.getPropertyValue('--lx-dot').trim().split(/[\s,]+/).filter(Boolean);
    if (rgb.length === 3) ink = rgb.join(', ');
    const p = Number.parseFloat(s.getPropertyValue('--lx-dot-max'));
    if (p > 0) peak = p;
    const h = s.getPropertyValue('--lx-dot-hot').trim().split(/[\s,]+/).filter(Boolean);
    if (h.length === 3) hot = h.join(', ');
  }
  document.addEventListener('themechange', () => { readColours(); if (still.matches) draw(); });

  function layout() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cols = Math.ceil(W / GAP) + 1;
    const rows = Math.ceil(H / GAP) + 1;
    const ox = (W - (cols - 1) * GAP) / 2;
    const oy = (H - (rows - 1) * GAP) / 2;
    n = cols * rows;
    xs = new Float32Array(n);
    ys = new Float32Array(n);
    for (let j = 0, i = 0; j < rows; j++) {
      for (let k = 0; k < cols; k++, i++) { xs[i] = ox + k * GAP; ys[i] = oy + j * GAP; }
    }
  }
  /**
   * The flowing lines: a few bundles of thin green lines that ripple slowly, like silk, in the corners of the page.
   * Each bundle follows one wave; its lines spread apart and close in along it, and fade out at both ends. A faint
   * band of green fills the bundle, so it reads as one ribbon.
   */
  function drawWaves() {
    const seg = 64;
    // On a phone the top bundle would run over the company name, so only the bottom one shows.
    for (const b of W < 901 ? WAVES.slice(0, 1) : WAVES) {
      const xa = W * b.x0;
      const xb = W * b.x1;
      const ph = t * b.speed * Math.PI * 2;
      const yAt = (u, i) => {
        const base = H * (b.y + b.tilt * u) + H * b.amp * Math.sin(u * b.k * Math.PI + ph);
        const spread = b.gap * (1 + 0.75 * Math.sin(u * Math.PI * 1.7 + ph * 0.6 + 1));
        return base + (i - (b.lines - 1) / 2) * spread + Math.sin(u * 3.1 + i * 0.45 + ph * 0.5) * 3;
      };
      const fade = (a) => {
        const g = ctx.createLinearGradient(xa, 0, xb, 0);
        g.addColorStop(0, `rgba(${ink}, 0)`);
        g.addColorStop(0.22, `rgba(${ink}, ${a})`);
        g.addColorStop(0.78, `rgba(${ink}, ${a})`);
        g.addColorStop(1, `rgba(${ink}, 0)`);
        return g;
      };
      // The ribbon: from the first line to the last.
      ctx.beginPath();
      for (let s = 0; s <= seg; s++) { const u = s / seg; ctx.lineTo(xa + (xb - xa) * u, yAt(u, 0)); }
      for (let s = seg; s >= 0; s--) { const u = s / seg; ctx.lineTo(xa + (xb - xa) * u, yAt(u, b.lines - 1)); }
      ctx.closePath();
      ctx.fillStyle = fade((0.05 * peak / 0.62).toFixed(3));
      ctx.fill();
      // The lines: most thin and soft, every fourth one brighter.
      for (let i = 0; i < b.lines; i++) {
        const strong = i % 4 === 1;
        ctx.beginPath();
        for (let s = 0; s <= seg; s++) {
          const u = s / seg;
          const x = xa + (xb - xa) * u;
          if (s === 0) ctx.moveTo(x, yAt(u, i)); else ctx.lineTo(x, yAt(u, i));
        }
        ctx.lineWidth = strong ? 1.5 : 1;
        ctx.strokeStyle = fade(((strong ? 0.55 : 0.26) * peak / 0.62).toFixed(3));
        ctx.stroke();
      }
    }
  }
  /** Draws the waves, then the dot grid, then the dots under the pointer. */
  function draw() {
    ctx.clearRect(0, 0, W, H);
    drawWaves();
    ctx.fillStyle = `rgba(${ink}, ${(DOT_ALPHA * peak / 0.62).toFixed(3)})`;
    ctx.beginPath();
    for (let i = 0; i < n; i++) ctx.rect(xs[i] - DOT / 2, ys[i] - DOT / 2, DOT, DOT);
    ctx.fill();
    // Under the pointer: the dots turn solid dark green and grow, strongest at the pointer.
    if (px > -1e3) {
      for (let i = 0; i < n; i++) {
        const near = 1 - Math.hypot(xs[i] - px, ys[i] - py) / LENS;
        if (near <= 0) continue;
        const s = 1.6 + near * 2.2;
        ctx.fillStyle = `rgba(${hot}, ${Math.min(1, 0.25 + near * 0.9).toFixed(3)})`;
        ctx.fillRect(xs[i] - s / 2, ys[i] - s / 2, s, s);
      }
    }
  }

  function step(now) {
    if (login.style.display === 'none') { frame = 0; return; }
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    t += dt;
    draw();
    frame = requestAnimationFrame(step);
  }

  window.addEventListener('resize', () => { layout(); if (still.matches) draw(); });
  login.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    px = e.clientX; py = e.clientY;
    if (still.matches) draw();
  });
  login.addEventListener('pointerleave', () => { px = -1e4; py = -1e4; if (still.matches) draw(); });

  return {
    start() {
      readColours();
      layout();
      if (still.matches) { draw(); return; }
      t = 0;
      last = 0;
      if (!frame) frame = requestAnimationFrame(step);
    }
  };
}