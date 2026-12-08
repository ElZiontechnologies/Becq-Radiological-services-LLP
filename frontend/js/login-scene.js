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