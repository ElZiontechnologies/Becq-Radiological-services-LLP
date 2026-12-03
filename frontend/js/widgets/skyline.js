/*
 * Due Skyline: a year of days as a heat map that folds up into an isometric skyline.
 * Draws on one canvas with one orthographic camera: the flat map is the same scene seen from straight above.
 * Imports nothing and touches the DOM only when mounted, so buildGrid can be tested in Node.
 */

const DAY = 86400000;
const ROWS = 7;
const FLAT = { yaw: 0, tilt: 90 };
const HOME = { yaw: 38, tilt: 32 };
const YAW = [8, 82];
const TILT = [18, 62];
const GAP = 0.08;
const TOP = 20;
const WAVE = 0.5;
const BLUE = '#0254b7';
const DRAG = 4;
const SECOND_CLICK = 230;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const rad = (deg) => deg * Math.PI / 180;

/* ---------- Grid (pure) ---------- */

/** "2026-11-30" as a UTC day in milliseconds. */
export const dayMs = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const isoOf = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * The days from the week containing `start` to `start + days - 1`, one column per week.
 * Days before `start` are `past` and never carry a count. The same date given twice is added up.
 */
export function buildGrid({ data = [], start, days = 365, weekStart = 1 }) {
  const byDay = new Map();
  for (const { date, count, detail } of data) {
    const day = byDay.get(date) || { count: 0, details: [] };
    day.count += count;
    if (detail) day.details.push(detail);
    byDay.set(date, day);
  }
  const first = dayMs(start);
  const lead = (new Date(first).getUTCDay() - weekStart + 7) % 7;
  const cells = [];
  for (let i = 0; i < lead + days; i++) {
    const ms = first + (i - lead) * DAY;
    const date = isoOf(ms);
    const past = i < lead;
    const day = past ? null : byDay.get(date);
    cells.push({ index: i, date, week: Math.floor(i / ROWS), row: i % ROWS, past, today: i === lead, count: day ? day.count : 0, detail: day ? day.details.join(', ') : '' });
  }
  const counts = cells.map((c) => c.count).filter(Boolean).sort((a, b) => a - b);
  const max = counts.length ? counts[counts.length - 1] : 0;
  const p95 = counts.length ? counts[Math.min(counts.length - 1, Math.ceil(counts.length * 0.95) - 1)] : 0;
  for (const cell of cells) {
    // Quarters of the 95th percentile: one exceptional day must not make every other day look empty.
    cell.level = cell.count ? clamp(Math.ceil(4 * cell.count / p95), 1, 4) : 0;
    cell.height = cell.count ? 0.4 + (cell.count / max) ** 0.85 * 7.2 : 0.2;
  }
  return { cells, weeks: Math.ceil(cells.length / ROWS), todayIndex: lead, max, total: counts.reduce((a, b) => a + b, 0) };
}

/* ---------- Words ---------- */

/** "Wed, 12 May, 2027". Put together by hand because browsers place the commas differently. */
export function dayLabel(iso, locale = 'en-IN') {
  const part = (options) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options }).format(new Date(dayMs(iso)));
  return `${part({ weekday: 'short' })}, ${part({ day: 'numeric' })} ${part({ month: 'short' })}, ${part({ year: 'numeric' })}`;
}

/* ---------- Colours ---------- */

function parseColour(text) {
  if (text.startsWith('#')) return [1, 3, 5].map((i) => parseInt(text.slice(i, i + 2), 16));
  return text.match(/[\d.]+/g).slice(0, 3).map(Number);
}
const blend = (a, b, t) => a.map((v, i) => Math.round(mix(v, b[i], t)));
const css = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;

/* ---------- Widget ---------- */

/** Views replace innerHTML without telling widgets; these are cleaned up once their root has left the page. */
const live = new Set();
const sweep = () => live.forEach((w) => { if (!w.root.isConnected) w.destroy(); });

const DEFAULTS = {
  data: [], start: '', days: 365, weekStart: 1, unit: 'machine', unitPlural: 'machines', title: '', stats: [], view: '3d', duration: 1300, orbit: true,
  maxHeight: 620, palette: ['#c9dcf5', '#7eaee9', '#2a73d0', '#0a3a84'], locale: 'en-IN', onPick: () => {}
};

const HTML = `
  <div class="sky-head"><div class="sky-title"></div>
    <div class="sky-toggle" role="group" aria-label="View"><i class="sky-knob"></i>
      <button type="button" data-view="2d" aria-label="Flat map"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/></svg></button>
      <button type="button" data-view="3d" aria-label="3D skyline"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 8 4.500v9L12 21l-8-4.500v-9zM12 12l8-4.500M12 12v9M12 12 4 7.500"/></svg></button></div></div>
  <div class="sky-box"><div class="sky-stage"><canvas tabindex="0" role="application"></canvas>
      <div class="sky-tr" aria-hidden="true"></div><div class="sky-bl" aria-hidden="true"></div>
      <div class="sky-tip" aria-hidden="true"><b></b><span></span><small></small><i></i></div></div>
    <div class="sky-foot"><div class="sky-hints"><span class="sky-hint2">Hover a day for details · click to list machines · arrow keys to explore</span><span class="sky-hint3">Drag to orbit · double-click to reset · click a building to list machines</span></div>
      <div class="sky-legend"><span>Less</span><span>More</span></div></div></div>
  <div class="sky-stats"><div class="sky-row"></div></div>
  <div class="sky-live" aria-live="polite"></div>`;

export function mountSkyline(host, options) {
  sweep();
  const opts = { ...DEFAULTS, ...options };
  const root = document.createElement('section');
  root.className = 'sky';
  root.innerHTML = HTML;
  host.replaceChildren(root);

  const find = (selector) => root.querySelector(selector);
  const stage = find('.sky-stage');
  const canvas = find('canvas');
  const ctx = canvas.getContext('2d');
  const tip = find('.sky-tip');
  const legend = find('.sky-legend');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');

  let grid;
  let order = [];
  let colours;
  let width = 0;
  let height = 0;
  let heights;
  let shown = new Float32Array(0);
  let view = '2d';
  let cam = 0;
  let rise = [];
  let morph = null;
  let yaw = HOME.yaw;
  let tilt = HOME.tilt;
  let resetting = false;
  let hovered = null;
  let focused = null;
  let isolated = null;
  let pinned = null;
  const dims = [0, 0, 0, 0, 0];
  let frame = 0;
  let last = 0;
  let drag = null;
  let pickTimer = 0;
  let touched = null;
  let dead = false;

  const active = () => hovered ?? focused;

  /* ---------- Camera ---------- */

  const gutter = () => width >= 520 ? 34 : 4;

  /** Turns grid coordinates (week, row, height) into screen units for the current angles. */
  function projector() {
    const a = rad(mix(FLAT.yaw, yaw, cam));
    const e = rad(mix(FLAT.tilt, tilt, cam));
    const [ca, sa, ce, se] = [Math.cos(a), Math.sin(a), Math.cos(e), Math.sin(e)];
    const plane = (x, y, z) => {
      const dx = x - grid.weeks / 2;
      const dy = y - ROWS / 2;
      return [dx * ca - dy * sa, (dx * sa + dy * ca) * se - z * ce];
    };
    return { plane, ca, sa };
  }

  /** Bounds of the whole scene in screen units, so every orbit angle fits its stage. */
  function bounds(plane) {
    const tall = grid.max ? 7.6 : 0.4;
    const points = [];
    for (const x of [0, grid.weeks]) for (const y of [0, ROWS + 1]) for (const z of [0, tall]) points.push(plane(x, y, z));
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    return { left: Math.min(...xs), top: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }

  function layout() {
    const flatScale = (width - gutter() - 4) / grid.weeks;
    const saved = [cam, yaw, tilt];
    [cam, yaw, tilt] = [1, HOME.yaw, HOME.tilt];
    const b = bounds(projector().plane);
    [cam, yaw, tilt] = saved;
    heights = { flat: TOP + ROWS * flatScale + 8, full: Math.min(opts.maxHeight, b.h * (width - 24) / b.w + 48) };
    root.classList.toggle('wide', width >= 560);
    root.style.setProperty('--sky-big', `${clamp(width * 0.05, 28, 48)}px`);
  }

  /** Sizes the canvas for the current morph and returns a function from grid coordinates to pixels. */
  function camera() {
    const h = Math.round(mix(heights.flat, heights.full, cam));
    const ratio = Math.min(2, devicePixelRatio || 1);
    if (h !== height || canvas.width !== Math.round(width * ratio)) {
      height = h;
      stage.style.height = `${h}px`;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(h * ratio);
      canvas.style.height = `${h}px`;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const p = projector();
    const b = bounds(p.plane);
    const flat = (width - gutter() - 4) / grid.weeks;
    const deep = Math.min((width - 24) / b.w, (h - 40) / b.h);
    const scale = mix(flat, deep, cam);
    const ox = mix(gutter() + grid.weeks * flat / 2, width / 2 - (b.left + b.w / 2) * deep, cam);
    const oy = mix(TOP + ROWS * flat / 2, h / 2 - (b.top + b.h / 2) * deep, cam);
    return { ...p, at: (x, y, z) => { const [u, v] = p.plane(x, y, z); return [ox + u * scale, oy + v * scale]; } };
  }

  /* ---------- Drawing ---------- */

  function readColours() {
    const style = getComputedStyle(root);
    const bg = parseColour(style.backgroundColor);
    const text = parseColour(style.color);
    colours = { bg, text, levels: [blend(bg, text, 0.075), ...opts.palette.map(parseColour)] };
  }

  function polygon(points) {
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
  }

  function drawCell(cell, at, lit) {
    const [x0, x1, y0, y1] = [cell.week + GAP, cell.week + 1 - GAP, cell.row + GAP, cell.row + 1 - GAP];
    const z = shown[cell.index] * rise[cell.week];
    const t = [at(x0, y0, z), at(x1, y0, z), at(x1, y1, z), at(x0, y1, z)];
    const faces = [t];
    if (cam > 0.01 && z > 0.01) {
      faces.push([t[3], t[2], at(x1, y1, 0), at(x0, y1, 0)], [t[2], t[1], at(x1, y0, 0), at(x1, y1, 0)]);
    }
    let colour = blend(colours.levels[cell.level], colours.bg, Math.max(cell.past ? 0.6 : 0, dims[cell.level] * 0.82));
    if (lit) colour = blend(colour, colours.text, 0.14);
    const shade = [0, 0.16, 0.3];
    faces.forEach((points, i) => {
      polygon(points);
      ctx.fillStyle = css(blend(colour, colours.text, shade[i]));
      ctx.fill();
      if (cell.today || lit) {
        ctx.strokeStyle = cell.today ? BLUE : css(colours.text);
        ctx.lineWidth = cell.today ? 2 : 1;
        ctx.stroke();
      }
    });
    cell.faces = faces;
    cell.roof = [(t[0][0] + t[2][0]) / 2, Math.min(...t.map((p) => p[1]))];
  }

  function drawLabels(at) {
    const months = new Intl.DateTimeFormat(opts.locale, { month: 'short', timeZone: 'UTC' });
    ctx.font = `11px ${getComputedStyle(root).fontFamily}`;
    ctx.fillStyle = css(blend(colours.bg, colours.text, 0.62));
    ctx.textBaseline = 'middle';
    let previous = -99;
    const label = (text, [x, y], alpha, align) => {
      if (alpha <= 0) return;
      ctx.globalAlpha = alpha;
      ctx.textAlign = align;
      ctx.fillText(text, x, y);
    };
    for (const cell of grid.cells) {
      const starts = cell.date.endsWith('-01') || cell.index === grid.todayIndex;
      if (!starts) continue;
      const gap = (at(cell.week, 0, 0)[0] - at(previous, 0, 0)[0]) ** 2 + (at(cell.week, 0, 0)[1] - at(previous, 0, 0)[1]) ** 2;
      if (gap < 28 ** 2) continue;
      previous = cell.week;
      const text = months.format(new Date(dayMs(cell.date)));
      const [x, y] = at(cell.week, 0, 0);
      label(text, [x, y - 10], 1 - cam * 2, 'left');
      label(text, at(cell.week + 0.5, ROWS + 0.75, 0), cam * 2 - 1, 'center');
    }
    if (width >= 520) {
      const days = new Intl.DateTimeFormat(opts.locale, { weekday: 'short', timeZone: 'UTC' });
      // Rows start on weekStart; 4 Jan 1970 was a Sunday.
      for (let row = 0; row < ROWS; row++) {
        const weekday = (opts.weekStart + row) % 7;
        if ([1, 3, 5].includes(weekday)) label(days.format(new Date((3 + weekday) * DAY)), [gutter() - 8, at(0, row + 0.5, 0)[1]], 1 - cam * 2, 'right');
      }
    }
    ctx.globalAlpha = 1;
  }

  function draw() {
    const c = camera();
    ctx.clearRect(0, 0, width, height);
    // Painter's order: far corner first, which depends only on the angle.
    order.sort((a, b) => (a.week - b.week) * c.sa + (a.row - b.row) * c.ca);
    const lit = active();
    for (const cell of order) drawCell(cell, c.at, lit === cell.index);
    if (cam < 0.5) drawCell(grid.cells[grid.todayIndex], c.at, lit === grid.todayIndex);
    drawLabels(c.at);
    placeTip();
  }

  /* ---------- Animation ---------- */

  function tick(now) {
    frame = 0;
    sweep();
    if (dead) return;
    const step = last ? Math.min(64, now - last) : 16;
    last = now;
    let moving = false;
    const jump = motion.matches;
    const near = 1 - Math.exp(-step / 90);

    if (morph) {
      const p = jump ? 1 : clamp((now - morph.start) / opts.duration, 0, 1);
      cam = mix(morph.cam, morph.to, ease(p));
      rise = morph.rise.map((from, week) => mix(from, morph.to, ease(clamp((p - WAVE * week / grid.weeks) / (1 - WAVE), 0, 1))));
      if (p === 1) morph = null;
      else moving = true;
    }
    grid.cells.forEach((cell) => {
      const diff = cell.height - shown[cell.index];
      if (Math.abs(diff) < 0.005 || jump) shown[cell.index] = cell.height;
      else { shown[cell.index] += diff * near; moving = true; }
    });
    const level = isolated ?? pinned;
    dims.forEach((value, i) => {
      const target = level === null || level === i ? 0 : 1;
      if (Math.abs(target - value) < 0.01 || jump) dims[i] = target;
      else { dims[i] += (target - value) * near; moving = true; }
    });
    if (resetting) {
      yaw += (HOME.yaw - yaw) * near;
      tilt += (HOME.tilt - tilt) * near;
      if (Math.abs(HOME.yaw - yaw) + Math.abs(HOME.tilt - tilt) < 0.1 || jump) { ({ yaw, tilt } = HOME); resetting = false; }
      else moving = true;
    }
    draw();
    if (moving) request();
    else last = 0;
  }

  function request() {
    if (!frame && !dead) frame = requestAnimationFrame(tick);
  }

  function setView(next) {
    view = next;
    root.classList.toggle('is3d', next === '3d');
    root.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === next)));
    const delay = next === '3d' && !motion.matches ? [0.55, 0.65] : [0, 0];
    find('.sky-tr').style.transitionDelay = `${delay[0] * opts.duration}ms`;
    find('.sky-bl').style.transitionDelay = `${delay[1] * opts.duration}ms`;
    morph = { start: performance.now(), to: next === '3d' ? 1 : 0, cam, rise: [...rise] };
    request();
  }

  /* ---------- Tooltip, announcements ---------- */

  const units = (n) => `${n} ${n === 1 ? opts.unit : opts.unitPlural}`;

  function placeTip() {
    const index = active();
    const cell = index === null ? null : grid.cells[index];
    tip.classList.toggle('on', !!cell && !(drag && drag.moved));
    if (!cell) return;
    const [x, y] = cell.roof;
    const half = tip.offsetWidth / 2;
    const left = clamp(x, half + 6, Math.max(half + 6, width - half - 6));
    const below = y - tip.offsetHeight - 14 < 0;
    tip.classList.toggle('below', below);
    tip.style.left = `${left - half}px`;
    tip.style.top = `${below ? y + 22 : y - tip.offsetHeight - 12}px`;
    tip.style.setProperty('--arrow', `${clamp(x - left + half, 12, 2 * half - 12)}px`);
  }

  function writeTip() {
    const index = active();
    if (index !== null) {
      const cell = grid.cells[index];
      const [count, date, detail] = tip.children;
      count.textContent = cell.past ? 'Already passed' : cell.count ? `${units(cell.count)} due` : `No ${opts.unitPlural} due`;
      date.textContent = dayLabel(cell.date, opts.locale) + (cell.today ? ' (today)' : '');
      detail.textContent = cell.detail;
    }
    request();
  }

  function hover(index) {
    if (hovered === index) return;
    hovered = index;
    canvas.classList.toggle('pick', index !== null && !grid.cells[index].past);
    writeTip();
  }

  function focusDay(index) {
    focused = index;
    if (index !== null) {
      const cell = grid.cells[index];
      const date = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).formatToParts(new Date(dayMs(cell.date)));
      const part = (type) => date.find((p) => p.type === type).value;
      find('.sky-live').textContent = `${cell.count ? units(cell.count) : `No ${opts.unitPlural}`} due on ${part('weekday')}, ${part('day')} ${part('month')} ${part('year')}`;
    }
    writeTip();
  }

  function pick(index) {
    const cell = grid.cells[index];
    if (!cell.past) opts.onPick(cell.date, cell);
  }

  /* ---------- Pointer ---------- */

  function inside(points, x, y) {
    let hit = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i];
      const [xj, yj] = points[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  }

  /** The day under the pointer: what was painted last is in front. */
  function cellAt(e) {
    const box = canvas.getBoundingClientRect();
    const [x, y] = [e.clientX - box.left, e.clientY - box.top];
    for (let i = order.length - 1; i >= 0; i--) if (order[i].faces.some((f) => inside(f, x, y))) return order[i].index;
    return null;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw, tilt, moved: false };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (drag && drag.id === e.pointerId && opts.orbit && view === '3d') {
      const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
      if (!drag.moved && Math.hypot(dx, dy) > DRAG) {
        drag.moved = true;
        resetting = false;
        canvas.setPointerCapture(e.pointerId);
        canvas.classList.add('drag');
      }
      if (drag.moved) {
        yaw = clamp(drag.yaw - dx * 0.25, ...YAW);
        // A finger only turns the skyline; tilting would fight with scrolling the page.
        if (e.pointerType === 'mouse') tilt = clamp(drag.tilt + dy * 0.2, ...TILT);
        request();
        return;
      }
    }
    if (e.pointerType === 'mouse') hover(cellAt(e));
  });
  const release = () => {
    const was = drag;
    drag = null;
    canvas.classList.remove('drag');
    request();
    return was && was.moved;
  };
  canvas.addEventListener('pointerup', (e) => {
    if (!drag || drag.id !== e.pointerId || release()) return;
    const index = cellAt(e);
    if (e.pointerType === 'mouse') {
      clearTimeout(pickTimer);
      if (index === null || e.detail > 1) return;
      // In 3D a second click means "reset the view", so the first one waits for it.
      if (view === '3d' && opts.orbit) pickTimer = setTimeout(() => { if (root.isConnected) pick(index); }, SECOND_CLICK);
      else pick(index);
      return;
    }
    if (index !== null && index === touched) { pick(index); return; }
    touched = index;
    hover(index);
  });
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !drag) hover(null); });
  canvas.addEventListener('dblclick', () => {
    clearTimeout(pickTimer);
    if (view === '3d' && opts.orbit) { resetting = true; request(); }
  });

  /* ---------- Keyboard ---------- */

  const MOVES = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -ROWS, ArrowRight: ROWS };
  canvas.addEventListener('keydown', (e) => {
    const end = grid.cells.length - 1;
    if (e.key in MOVES) focusDay(focused === null ? grid.todayIndex : clamp(focused + MOVES[e.key], grid.todayIndex, end));
    else if (e.key === 'Home') focusDay(grid.todayIndex);
    else if (e.key === 'End') focusDay(end);
    else if (e.key === 'Escape') { hovered = null; touched = null; focusDay(null); }
    else if ((e.key === 'Enter' || e.key === ' ') && focused !== null) pick(focused);
    else return;
    if (e.key in MOVES) hovered = null;
    e.preventDefault();
    writeTip();
  });
  canvas.addEventListener('blur', () => focusDay(null));

  /* ---------- Toggle and legend ---------- */

  root.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { if (view !== b.dataset.view) setView(b.dataset.view); }));

  function drawLegend() {
    legend.querySelectorAll('button').forEach((b) => b.remove());
    const names = ['Nothing due', 'Few', 'Some', 'Many', 'Most'];
    colours.levels.forEach((colour, level) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.style.background = css(colour);
      b.setAttribute('aria-label', `${names[level]}: show only these days`);
      b.setAttribute('aria-pressed', String(pinned === level));
      const only = (value) => { isolated = value; request(); };
      b.addEventListener('pointerenter', () => only(level));
      b.addEventListener('pointerleave', () => only(null));
      b.addEventListener('focus', () => only(level));
      b.addEventListener('blur', () => only(null));
      b.addEventListener('click', () => {
        pinned = pinned === level ? null : level;
        [...legend.querySelectorAll('button')].forEach((other, i) => other.setAttribute('aria-pressed', String(pinned === i)));
        request();
      });
      legend.lastElementChild.before(b);
    });
  }

  /* ---------- Content ---------- */

  function statElement({ label, value, unit, sub, tone }) {
    const el = document.createElement('div');
    el.className = tone === 'red' ? 'sky-stat red' : 'sky-stat';
    el.innerHTML = '<small></small><p><b></b> <span></span></p><em></em>';
    const put = (selector, text) => { el.querySelector(selector).textContent = text ?? ''; };
    put('small', label);
    put('b', value);
    put('span', unit);
    put('em', sub);
    return el;
  }

  function fill() {
    grid = buildGrid(opts);
    order = [...grid.cells];
    const before = shown;
    shown = Float32Array.from(grid.cells, (c) => before[c.index] ?? 0.2);
    rise = Array.from({ length: grid.weeks }, (_, w) => rise[w] ?? cam);
    if (hovered !== null && hovered >= grid.cells.length) hovered = null;
    if (focused !== null && focused >= grid.cells.length) focused = null;
    // opts.title is HTML; whoever passes it escapes it.
    find('.sky-title').innerHTML = opts.title || `<b>${grid.total}</b> ${grid.total === 1 ? opts.unit : opts.unitPlural} due in the next 12 months`;
    canvas.setAttribute('aria-label', `${units(grid.total)} due in the next ${opts.days} days. Use the arrow keys to move between days and Enter to list a day.`);
    find('.sky-row').replaceChildren(...opts.stats.map(statElement));
    find('.sky-tr').replaceChildren(...opts.stats.slice(0, 2).map(statElement));
    find('.sky-bl').replaceChildren(...opts.stats.slice(2, 4).map(statElement));
    root.style.setProperty('--sky-acc', opts.palette[3]);
    root.style.setProperty('--sky-time', `${opts.duration}ms`);
    readColours();
    drawLegend();
  }

  /* ---------- Life ---------- */

  const resize = new ResizeObserver(() => {
    const next = stage.clientWidth;
    if (!next || next === width) return;
    width = next;
    layout();
    request();
  });
  const seen = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    seen.disconnect();
    if (opts.view === '3d') setView('3d');
  }, { threshold: 0.35 });
  const onMotion = () => request();

  const widget = {
    root,
    update(partial) {
      Object.assign(opts, partial);
      fill();
      layout();
      writeTip();
    },
    destroy() {
      if (dead) return;
      dead = true;
      live.delete(widget);
      cancelAnimationFrame(frame);
      clearTimeout(pickTimer);
      resize.disconnect();
      seen.disconnect();
      motion.removeEventListener('change', onMotion);
      root.remove();
    }
  };

  fill();
  width = stage.clientWidth || 320;
  layout();
  setView('2d');
  morph = null;
  resize.observe(stage);
  seen.observe(root);
  motion.addEventListener('change', onMotion);
  live.add(widget);
  return widget;
}
