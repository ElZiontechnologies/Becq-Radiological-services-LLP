/*
 * Generated artwork for the glass folders: a domain-warped noise field shaded as a liquid surface. Painted once per
 * recipe, seed and size into a canvas, a few rows a frame from one shared queue, so a page of folders never janks.
 * Each folder gets one of eight palettes and one of four styles, picked from its code, so a folder keeps its look and
 * the folders on a page look different from each other.
 */

/**
 * The palettes: mid tones, dark enough to stand out on the light page and light enough to stand out on the dark one.
 * Every palette runs dark, mid, light, dark, pale, mid, near white, like the app's green (the first).
 */
export const PALETTES = {
  green: ['#0c4a36', '#12855c', '#3fae82', '#0f6447', '#8fd3b4', '#1a7a56', '#d5f0e3'],
  ocean: ['#0b3a5c', '#1565a8', '#3b8fd6', '#0e4f80', '#9cc9ef', '#1d6fb0', '#dcecfa'],
  plum: ['#3d1a4f', '#6b2f8a', '#9a5cc0', '#52246b', '#c9a3e0', '#7a3a9c', '#efe2f7'],
  amber: ['#5c2d0a', '#b5621b', '#e39a3b', '#8a4512', '#f5cd8a', '#c97424', '#fbecd2'],
  rose: ['#5a1630', '#a8325e', '#d9668f', '#7e2045', '#f1b3c9', '#b8416c', '#fbe3ec'],
  teal: ['#083d44', '#0f7c84', '#33b3b8', '#0b5c63', '#9fe0e0', '#138a92', '#dbf5f4'],
  indigo: ['#1e1b4b', '#3730a3', '#6366f1', '#312e81', '#a5b4fc', '#4338ca', '#e0e7ff'],
  slate: ['#1f2933', '#3e4c59', '#7b8794', '#323f4b', '#cbd2d9', '#52606d', '#eef1f4']
};

/**
 * The styles. marble: swirled liquid with veins. silk: the swirl drawn out into long streaks. ripple: the field cut
 * into bands like the lines of a contour map. mesh: a soft, glossy blend of the colours with hardly any swirl.
 */
export const STYLES = {
  marble: { style: 'marble', scale: 0.7, warp: 3.2, angle: -0.8, gloss: 0.45, veins: 0.35 },
  silk: { style: 'streak', scale: 0.8, warp: 2.4, angle: -0.5, gloss: 0.5, veins: 0.1 },
  ripple: { style: 'ripple', scale: 0.55, warp: 2.2, angle: 0.4, gloss: 0.35, veins: 0 },
  mesh: { style: 'mesh', scale: 0.42, warp: 1.1, angle: 0.9, gloss: 0.25, veins: 0 }
};

/** The recipe for an art name, "palette:style" (an unknown part falls back to the green marble). */
export const recipeOf = (name) => {
  const [palette, style] = String(name).split(':');
  return { ...(STYLES[style] || STYLES.marble), colors: PALETTES[palette] || PALETTES.green };
};

/** A stable small integer for a string. */
export function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * The palette, style and seed for a folder. With `index`, its place in the list of folders, the palette and style
 * go round in turn: eight palettes against four styles and five folders a row, so no two folders side by side or
 * one above the other look alike. Without it they come from the key. The swirl itself always comes from the key.
 */
export const artFor = (key, index) => {
  const h = hashString(String(key));
  const palettes = Object.keys(PALETTES);
  const styles = Object.keys(STYLES);
  const n = Number.isInteger(index) && index >= 0 ? index : null;
  const palette = palettes[(n ?? h) % palettes.length];
  const style = styles[(n === null ? h >>> 3 : n + Math.floor(n / palettes.length)) % styles.length];
  return { name: `${palette}:${style}`, seed: (h >>> 8) % 997 };
};

function hexToRgb(hex) {
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = /^[0-9a-f]{6}$/i.test(h) ? parseInt(h, 16) : 0x808080;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** A small seedable PRNG (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seeded gradient noise, summed into fractal octaves with a rotation between each. */
function makeFbm(seed) {
  const r = rng(seed);
  const perm = new Uint8Array(512);
  const grad = new Float32Array(512);
  const p = [];
  for (let i = 0; i < 256; i++) p.push(i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  for (let i = 0; i < 256; i++) { const a = r() * Math.PI * 2; grad[i * 2] = Math.cos(a); grad[i * 2 + 1] = Math.sin(a); }
  const noise = (x, y) => {
    const xi = Math.floor(x); const yi = Math.floor(y);
    const xf = x - xi; const yf = y - yi;
    const X = xi & 255; const Y = yi & 255;
    const h00 = perm[X + perm[Y]] * 2; const h10 = perm[X + 1 + perm[Y]] * 2;
    const h01 = perm[X + perm[Y + 1]] * 2; const h11 = perm[X + 1 + perm[Y + 1]] * 2;
    const d00 = grad[h00] * xf + grad[h00 + 1] * yf;
    const d10 = grad[h10] * (xf - 1) + grad[h10 + 1] * yf;
    const d01 = grad[h01] * xf + grad[h01 + 1] * (yf - 1);
    const d11 = grad[h11] * (xf - 1) + grad[h11 + 1] * (yf - 1);
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
    const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    return d00 + u * (d10 - d00) + v * (d01 - d00 + u * (d11 - d01 - d10 + d00));
  };
  return (x, y, octaves) => {
    let sum = 0; let amp = 0.5;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise(x, y);
      const nx = 1.6 * x + 1.2 * y + 7.1;
      y = -1.2 * x + 1.6 * y + 3.3;
      x = nx;
      amp *= 0.5;
    }
    return sum;
  };
}

/**
 * The picture as a job spread over frames: the field is domain-warped twice, sampled on a half-size grid and
 * brought up with Catmull-Rom, normalised by its percentiles, then lit as a liquid surface (diffuse, a tight
 * specular, fine striations along the contours). `streak` squeezes one axis first into a long-exposure smear.
 */
function createArtJob(width, height, recipe, seed) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const stops = recipe.colors.map((c, i) => ({ t: i / (recipe.colors.length - 1), c: hexToRgb(c) }));
  const { scale = 0.7, warp = 3, gloss = 0.4, veins = 0 } = recipe;
  const streak = recipe.style === 'streak';
  const ripple = recipe.style === 'ripple';
  const fbm = makeFbm(seed * 977 + 13);
  const r = rng(seed + 1);
  const ox = r() * 50; const oy = r() * 50;
  const angle = (recipe.angle || 0) + (r() - 0.5) * 0.5;
  const ca = Math.cos(angle); const sa = Math.sin(angle);
  const m = Math.min(w, h);
  const gw = Math.ceil(w / 2) + 3; const gh = Math.ceil(h / 2) + 3;
  const G = new Float32Array(gw * gh); const GQ = new Float32Array(gw * gh);
  const F = new Float32Array(w * h); const Q = new Float32Array(w * h);
  const pixels = new Uint8ClampedArray(w * h * 4);
  let row = 0;

  const field = (gy) => {
    for (let gx = 0; gx < gw; gx++) {
      const u = ((gx - 1) * 2 - w / 2) / m;
      const v = ((gy - 1) * 2 - h / 2) / m;
      let px = (u * ca - v * sa) * scale;
      let py = (u * sa + v * ca) * scale;
      if (streak) { px *= 0.14; py *= 2.2; }
      px += ox; py += oy;
      const qx = fbm(px, py, 3); const qy = fbm(px + 5.2, py + 1.3, 3);
      const rx = fbm(px + warp * qx + 1.7, py + warp * qy + 9.2, 3);
      const ry = fbm(px + warp * qx + 8.3, py + warp * qy + 2.8, 3);
      G[gy * gw + gx] = fbm(px + warp * rx, py + warp * ry, 4);
      GQ[gy * gw + gx] = Math.sqrt(qx * qx + qy * qy);
    }
  };
  const upsample = () => {
    const cr = (a, b, c, d) => (-a + 9 * b + 9 * c - d) / 16;
    const T = new Float32Array(w * gh);
    for (let gy = 0; gy < gh; gy++) {
      const o = gy * gw;
      for (let x = 0; x < w; x++) { const c = (x >> 1) + 1; T[gy * w + x] = x & 1 ? cr(G[o + c - 1], G[o + c], G[o + c + 1], G[o + c + 2]) : G[o + c]; }
    }
    for (let y = 0; y < h; y++) {
      const c = (y >> 1) + 1;
      for (let x = 0; x < w; x++) {
        F[y * w + x] = y & 1 ? cr(T[(c - 1) * w + x], T[c * w + x], T[(c + 1) * w + x], T[(c + 2) * w + x]) : T[c * w + x];
        const gx = (x >> 1) + 1;
        const q0 = GQ[c * gw + gx];
        const qx = x & 1 ? (q0 + GQ[c * gw + gx + 1]) / 2 : q0;
        const q1 = y & 1 ? (x & 1 ? (GQ[(c + 1) * gw + gx] + GQ[(c + 1) * gw + gx + 1]) / 2 : GQ[(c + 1) * gw + gx]) : qx;
        Q[y * w + x] = (qx + q1) / 2;
      }
    }
  };
  const colorize = () => {
    const sample = [];
    const stride = Math.max(1, Math.floor(F.length / 4096));
    for (let i = 0; i < F.length; i += stride) sample.push(F[i]);
    sample.sort((a, b) => a - b);
    const lo = sample[Math.floor(sample.length * 0.02)];
    const hi = sample[Math.floor(sample.length * 0.98)];
    const k = 1 / (hi - lo || 1);
    const lx = -0.55; const ly = -0.65; const lz = 0.52;
    const slope = k * m * 0.012;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        let t = (F[i] - lo) * k;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        // ripple: the field in bands, each one running dark to light like a contour line.
        if (ripple) t = 0.5 + 0.5 * Math.sin(t * 19);
        let j = 1;
        while (j < stops.length - 1 && stops[j].t < t) j++;
        const a = stops[j - 1]; const b = stops[j];
        let f = (t - a.t) / (b.t - a.t || 1);
        f = f < 0 ? 0 : f > 1 ? 1 : f;
        f = f * f * (3 - 2 * f);
        const gx = (F[x < w - 1 ? i + 1 : i] - F[x > 0 ? i - 1 : i]) * slope;
        const gy = (F[y < h - 1 ? i + w : i] - F[y > 0 ? i - w : i]) * slope;
        const nd = (-gx * lx - gy * ly + lz) / Math.sqrt(gx * gx + gy * gy + 1);
        const spec = Math.pow(nd > 0 ? nd : 0, 24) * gloss * 255;
        const silk = 1 + 0.035 * Math.sin(t * 150 + Q[i] * 24);
        const vein = veins * Math.max(0, 1 - Math.abs(Q[i] - 0.42) * 14) * 0.6;
        const lit = (0.82 + 0.28 * nd) * silk * (1 - vein);
        pixels[i * 4] = (a.c[0] + (b.c[0] - a.c[0]) * f) * lit + spec;
        pixels[i * 4 + 1] = (a.c[1] + (b.c[1] - a.c[1]) * f) * lit + spec;
        pixels[i * 4 + 2] = (a.c[2] + (b.c[2] - a.c[2]) * f) * lit + spec;
        pixels[i * 4 + 3] = 255;
      }
    }
  };
  const step = (rows) => {
    if (row >= gh) return true;
    const end = Math.min(gh, row + Math.max(1, rows));
    while (row < end) field(row++);
    if (row < gh) return false;
    upsample();
    colorize();
    return true;
  };
  return { width: w, height: h, pixels, step };
}

/* One shared painter: every folder queues its art here and the queue spends a few milliseconds a frame. */
const cache = new Map();
const queue = [];
let pumping = false;

function pump() {
  if (pumping) return;
  pumping = true;
  const tick = () => {
    const until = performance.now() + 7;
    while (queue.length && performance.now() < until) {
      const head = queue[0];
      if (head.job.step(4)) {
        queue.shift();
        const c = document.createElement('canvas');
        c.width = head.job.width;
        c.height = head.job.height;
        c.getContext('2d').putImageData(new ImageData(head.job.pixels, c.width, c.height), 0, 0);
        head.done(c);
      }
    }
    if (queue.length) requestAnimationFrame(tick);
    else pumping = false;
  };
  requestAnimationFrame(tick);
}

/** The painted picture, from the cache or the queue. */
function paint(name, seed, w, h) {
  const key = [name, seed, w, h].join('|');
  let p = cache.get(key);
  if (!p) {
    p = new Promise((done) => { queue.push({ job: createArtJob(w, h, recipeOf(name), seed), done }); pump(); });
    cache.set(key, p);
  }
  return p;
}

/** Paints every canvas[data-art] in root (name and seed in data-art / data-seed) and marks it ready. */
export function paintArt(root) {
  const density = Math.min(1.25, Math.max(1, window.devicePixelRatio || 1));
  root.querySelectorAll('canvas[data-art]:not([data-asked])').forEach((canvas) => {
    canvas.dataset.asked = '1';
    const w = Math.round(Number(canvas.getAttribute('width')) * density);
    const h = Math.round(Number(canvas.getAttribute('height')) * density);
    paint(canvas.dataset.art, Number(canvas.dataset.seed), w, h).then((src) => {
      if (!canvas.isConnected) return;
      canvas.width = src.width;
      canvas.height = src.height;
      canvas.getContext('2d').drawImage(src, 0, 0);
      canvas.dataset.ready = '1';
    });
  });
}
