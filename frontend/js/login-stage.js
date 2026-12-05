/**
 * The sign-in page's left panel: the BECQ logo, a giant "BECQ" wordmark drawn from a geometric alphabet (js/kiln.js)
 * and the company's name under it, over a moving glow (js/login-glow.js). The letters rise out of the baseline the first
 * time the page shows, swell under the pointer like a variable font, and press flat when clicked. Behind the name,
 * 26 small QA machines keep flying out of the screen from its middle towards the viewer (they halt while the pointer
 * is on one). With reduced motion everything simply sits still.
 */
import { approach, clamp, glyphPath, layoutWord, lensWeights } from './kiln.js';
import { mountGlow } from './login-glow.js';

const WORD = 'BECQ';
const BASE = 1;        // resting weight
const BOOST = 0.42;    // extra weight at the pointer
const RADIUS = 150;    // how far the swell reaches, in glyph units
const SVG = 'http://www.w3.org/2000/svg';

let started = false;
let glow = null;
let stream = null;

const MACHINES = 26;     // /images/login/m-01.webp … m-26.webp
const FLIGHT_S = 9;      // seconds a machine takes from the middle to past the edge

/**
 * Builds the panel the first time the sign-in page appears (desktop only; phones hide the panel), and restarts its
 * moving backdrop each later time (after a sign-out).
 */
export function startLoginStage() {
  if (started) { glow?.resume(); stream?.resume(); return; }
  if (!matchMedia('(min-width: 901px)').matches) return;
  const art = document.getElementById('loginArt');
  if (!art) return;
  started = true;

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const lay = layoutWord(WORD);
  const centres = lay.letters.map((l) => l.x + l.w / 2);
  const k = lay.letters.map(() => BASE);
  let goal = k.slice();

  art.innerHTML = `<div class="lg-machines">${Array.from({ length: MACHINES }, (_, i) =>
      `<span class="lg-mc"><img src="/images/login/m-${String(i + 1).padStart(2, '0')}.webp" alt="" draggable="false"></span>`).join('')}</div>
    <div class="lg-stage">
      <div class="lg-name">
        <div class="lg-head">
          <img class="lg-logo" src="/images/logo-mark-hd.svg" alt="" width="132" height="132">
          <svg class="lg-word" viewBox="0 ${lay.top} ${lay.width} ${lay.bottom - lay.top}" aria-hidden="true"></svg>
        </div>
        <p class="lg-tag">Radiological Service Provider LLP</p>
      </div>
    </div>`;
  const word = art.querySelector('.lg-word');
  const paths = lay.letters.map((l, i) => {
    const g = document.createElementNS(SVG, 'g');
    g.setAttribute('class', 'lg-l');
    g.style.setProperty('--d', `${160 + i * 90}ms`);
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', glyphPath(l.ch, BASE, l.x));
    g.append(p);
    word.append(g);
    p.addEventListener('click', () => stamp(i));
    return p;
  });

  // ---- One loop eases every letter toward its goal weight, writing straight to the paths ----
  let frame = 0;
  let last = 0;
  const step = (now) => {
    const dt = last ? (now - last) / 1000 : 1 / 60;
    last = now;
    let busy = false;
    for (let i = 0; i < k.length; i++) {
      const next = still.matches ? goal[i] : approach(k[i], goal[i], 0.16, dt);
      k[i] = Math.abs(next - goal[i]) < 1e-3 ? goal[i] : next;
      if (k[i] !== goal[i]) busy = true;
      paths[i].setAttribute('d', glyphPath(lay.letters[i].ch, k[i], lay.letters[i].x));
    }
    frame = busy ? requestAnimationFrame(step) : 0;
  };
  const kick = () => { if (!frame) { last = 0; frame = requestAnimationFrame(step); } };

  word.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const r = word.getBoundingClientRect();
    goal = lensWeights(centres, ((e.clientX - r.left) / r.width) * lay.width, BASE, BOOST, RADIUS);
    kick();
  });
  word.addEventListener('pointerleave', () => { goal = lensWeights(centres, null, BASE, BOOST, RADIUS); kick(); });

  /** A click presses the letter: it squashes, then settles back from a heavier weight. */
  function stamp(i) {
    k[i] = clamp(k[i] + 0.55, 0.4, 1.6);
    kick();
    if (!still.matches && paths[i].animate) {
      paths[i].animate([
        { transform: 'none' },
        { transform: 'scale(1.05, 0.8)', offset: 0.25 },
        { transform: 'scale(0.98, 1.05)', offset: 0.6 },
        { transform: 'none' }
      ], { duration: 620, easing: 'cubic-bezier(.3,.7,.3,1)' });
    }
  }

  // Behind it all, soft BECQ blue and green glows drift in from the corners (js/login-glow.js).
  glow = mountGlow(art);

  stream = flyOut(art, still);

  // The letters rise in once the panel is on screen.
  requestAnimationFrame(() => requestAnimationFrame(() => art.classList.add('lg-shown')));
}

/**
 * The machines fly out of the screen: each starts tiny and faint deep in the middle, then comes towards the viewer,
 * growing and speeding up as it goes, and leaves past the panel's edge; then it sets off again from the middle in a
 * new direction. They leave one after another, so the stream never stops. A pointer on a machine slows them all to a
 * halt; moving over the panel leans the stream a touch. Runs only while the sign-in page shows. With reduced motion
 * they hang still at points along their way.
 */
function flyOut(art, still) {
  const items = [...art.querySelectorAll('.lg-mc')];
  const n = items.length;
  // Directions spread round the circle (golden angle), each nudged at random, so the stream fills every side.
  const dir = items.map((_, i) => i * 2.39996 + Math.random() * 0.5);
  // How far along its flight each machine is (0 = deep in the middle, 1 = past the edge); negative = not yet left.
  const along = items.map((_, i) => (still.matches ? (i + 0.5) / n : -i / n));
  let speed = 1;          // 1 = flying, 0 = held by the pointer
  let hold = 0;
  let lean = [0, 0];
  let frame = 0;
  let last = 0;

  const place = () => {
    const w = art.clientWidth;
    const h = art.clientHeight;
    items.forEach((el, i) => {
      const p = along[i];
      if (p < 0) { el.style.opacity = '0'; return; }
      // Perspective: depth z runs from far (1) to near (0.16); distance and size both go as 1/z. They start just
      // behind the name and end past the panel's edge.
      const z = 1 - p * 0.84;
      const r = 0.2 / z;                        // fraction of the half-panel: 0.2 at the start, 1.25 at the end
      const x = w / 2 + Math.cos(dir[i]) * r * w * 0.5 + lean[0] * 14 * (1 - z);
      const y = h / 2 + Math.sin(dir[i]) * r * h * 0.5 + lean[1] * 10 * (1 - z);
      const size = Math.min(1.9, 0.3 / z);
      // Seen from the moment it leaves the middle (a quick fade in), gone again at the edge.
      const fade = Math.min(1, p / 0.05) * Math.min(1, (1 - p) / 0.1);
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) scale(${size.toFixed(3)})`;
      el.style.opacity = fade.toFixed(3);
      el.style.zIndex = String(Math.round(p * 100));
    });
  };
  const loop = (now) => {
    if (!art.isConnected || !art.offsetParent || document.hidden) { frame = 0; return; }
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    speed += ((hold ? 0 : 1) - speed) * Math.min(1, dt * 5);
    for (let i = 0; i < n; i++) {
      along[i] += speed * dt / FLIGHT_S;
      if (along[i] >= 1) { along[i] -= 1; dir[i] += 1.3 + Math.random() * 2.2; }
    }
    place();
    frame = still.matches ? 0 : requestAnimationFrame(loop);
  };
  const resume = () => { if (!frame) { last = 0; frame = requestAnimationFrame(loop); } };

  items.forEach((el) => {
    el.addEventListener('pointerenter', () => { hold++; });
    el.addEventListener('pointerleave', () => { hold = Math.max(0, hold - 1); });
  });
  art.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const r = art.getBoundingClientRect();
    lean = [((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1];
  });
  art.addEventListener('pointerleave', () => { lean = [0, 0]; });
  new ResizeObserver(() => { if (!frame) place(); }).observe(art);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
  resume();
  return { resume };
}
