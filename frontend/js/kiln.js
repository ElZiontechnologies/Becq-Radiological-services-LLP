/* The geometric capitals of the sign-in page's "BECQ" wordmark, after the 21st "Kiln wordmark footer". Every letter is
   SVG built from numbers, so its stroke weight is a number too: the wordmark swells under the pointer like a variable
   font. Pure functions only; the page wiring is in login-stage.js. */

const XH = 100;          // x-height, in glyph units
const ASC = 36;          // ascender: capitals run from -ASC to XH
const DESC = 36;         // descender (the Q's tail)
const SQUARE = 2.4;      // superellipse exponent of every bowl: 2 is an ellipse, higher is squarer
const TAU = Math.PI * 2;

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Shoelace area. Positive is clockwise on screen (y points down). */
const signedArea = (p) => {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const j = (i + 1) % p.length;
    a += p[i][0] * p[j][1] - p[j][0] * p[i][1];
  }
  return a / 2;
};

/** Fill shapes run clockwise, holes anticlockwise, so one nonzero path holds a whole glyph. */
const orient = (p, sign) => (signedArea(p) * sign >= 0 ? p : p.slice().reverse());

const sePt = (cx, cy, rx, ry, t) => {
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [cx + rx * Math.sign(c) * Math.abs(c) ** (2 / SQUARE), cy + ry * Math.sign(s) * Math.abs(s) ** (2 / SQUARE)];
};

/** A bowl in the box (x0, y0)–(x1, y1), V thick at the sides and h at top and bottom: outline and counter. */
const ring = (x0, y0, x1, y1, V, h) => {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const rx = (x1 - x0) / 2;
  const ry = (y1 - y0) / 2;
  const irx = Math.max(1, rx - V);
  const iry = Math.max(1, ry - h);
  const outer = [];
  const inner = [];
  for (let i = 0; i < 96; i++) {
    const t = (i / 96) * TAU;
    outer.push(sePt(cx, cy, rx, ry, t));
    inner.push(sePt(cx, cy, irx, iry, t));
  }
  return [orient(outer, 1), orient(inner, -1)];
};

/** Sutherland–Hodgman against one half-plane [axis, at, side]: keeps points where (p[axis] - at) * side <= 0. */
const clipHalf = (poly, [axis, at, side]) => {
  const out = [];
  const inside = (p) => (p[axis] - at) * side <= 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ia = inside(a);
    if (ia) out.push(a);
    if (ia !== inside(b)) {
      const u = (at - a[axis]) / (b[axis] - a[axis]);
      out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
    }
  }
  return out;
};

/** The part of a shape inside every half-plane: flat, cut terminals. */
const keep = (shape, ...halves) =>
  shape.map((poly) => halves.reduce(clipHalf, poly)).filter((poly) => poly.length >= 3 && Math.abs(signedArea(poly)) > 1e-6);

const rect = (x0, y0, x1, y1) => orient([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], 1);
const diag = (xa, ya, xb, yb, t) => orient([[xa, ya], [xa + t, ya], [xb + t, yb], [xb, yb]], 1);

/** [advance width, (V, h) => shapes]. Widths never depend on the weight, so a letter swells without re-flowing. */
const GLYPHS = {
  B: [118, (V, h) => {
    const m = (XH - ASC) / 2;
    return [
      rect(0, -ASC, V, XH),
      rect(0, -ASC, 52, -ASC + h), rect(0, m - h / 2, 58, m + h / 2), rect(0, XH - h, 58, XH),
      ...keep(ring(0, -ASC, 104, m + h / 2, V, h), [0, 52, -1]),
      ...keep(ring(0, m - h / 2, 118, XH, V, h), [0, 58, -1])
    ];
  }],
  C: [112, (V, h) => keep(ring(0, -ASC, 152, XH, V * 1.05, h), [0, 112, 1])],
  E: [98, (V, h) => {
    const m = (XH - ASC) / 2;
    return [rect(0, -ASC, V, XH), rect(0, -ASC, 98, -ASC + h), rect(0, m - h / 2, 86, m + h / 2), rect(0, XH - h, 98, XH)];
  }],
  Q: [144, (V, h) => [...ring(0, -ASC, 144, XH, V * 1.05, h), diag(76, 62, 144 - V * 1.1, XH + DESC * 0.8, V * 1.1)]]
};

/** Stroke weights for a weight factor k: k = 1 is the reference; verticals move more than horizontals. */
const strokes = (k) => {
  const w = clamp(Number.isFinite(k) ? k : 1, 0.4, 1.6);
  return { V: 30 * w, h: 19 * (0.55 + 0.45 * w) };
};

const n1 = (v) => String(Math.round(v * 10) / 10);

/** One glyph as an SVG path at weight k, shifted right by dx. Unknown characters are "". */
export const glyphPath = (ch, k, dx = 0) => {
  const g = GLYPHS[ch];
  if (!g) return '';
  const { V, h } = strokes(k);
  return g[1](V, h).map((poly) => 'M' + poly.map((p) => n1(p[0] + dx) + ' ' + n1(p[1])).join('L') + 'Z').join('');
};

/** A word in capitals on one line: where each letter starts, the total width, and the vertical extent. */
export const layoutWord = (word, tracking = 10) => {
  const letters = [];
  let x = 0;
  for (const ch of word) {
    const g = GLYPHS[ch];
    if (!g) continue;
    letters.push({ ch, x, w: g[0] });
    x += g[0] + tracking;
  }
  return {
    letters,
    width: letters.length ? x - tracking : 0,
    top: -ASC,
    bottom: word.includes('Q') ? XH + DESC : XH
  };
};

/** The weight lens: each letter's target weight for a pointer at px (null = away). */
export const lensWeights = (centres, px, base, boost, radius) =>
  centres.map((c) => {
    if (px === null || !Number.isFinite(px) || !(radius > 0)) return base;
    const d = (c - px) / radius;
    return base + boost * Math.exp(-d * d);
  });

/** Frame-rate independent ease toward a target: k is the fraction closed per 1/60 s. */
export const approach = (from, to, k, dt) => to + (from - to) * (1 - clamp(k, 0, 1)) ** (clamp(dt, 0, 0.1) * 60);
