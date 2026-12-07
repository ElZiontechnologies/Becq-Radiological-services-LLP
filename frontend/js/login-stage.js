/**
 * The sign-in page's left panel: the BECQ logo, a giant "BECQ" wordmark drawn from a geometric alphabet (js/kiln.js)
 * and the company's name under it, over a still glow (js/login-glow.js). The letters rise out of the baseline the first
 * time the page shows, swell under the pointer like a variable font, and press flat when clicked. Below the name, one
 * of the machines BECQ tests (js/login-machines.js), a different one each visit, goes through an exam. With reduced
 * motion everything simply sits still.
 */
import { approach, clamp, glyphPath, layoutWord, lensWeights } from './kiln.js';
import { mountGlow } from './login-glow.js';
import { MACHINES, machineSvg, pickMachine } from './login-machines.js';

const WORD = 'BECQ';
const BASE = 1;        // resting weight
const BOOST = 0.42;    // extra weight at the pointer
const RADIUS = 150;    // how far the swell reaches, in glyph units
const SVG = 'http://www.w3.org/2000/svg';

let started = false;

/* Which machine showed last, kept across visits so the next visit shows another one. */
const LAST_MACHINE = 'becq.loginMachine';

/** Draws a machine other than the one shown last time into the panel, in place of the one there. */
function showMachine(art) {
  let last = -1;
  try { last = Number.parseInt(localStorage.getItem(LAST_MACHINE), 10); } catch { /* private mode: any machine */ }
  const i = pickMachine(MACHINES.length, last);
  try { localStorage.setItem(LAST_MACHINE, String(i)); } catch { /* private mode: fine */ }
  const box = document.createElement('div');
  box.innerHTML = machineSvg(i);
  // In the same place in the panel, so it stays above the glow and under the name.
  art.querySelector('.lg-xray').replaceWith(box.firstElementChild);
}

/**
 * Builds the panel the first time the sign-in page appears (desktop only; phones hide the panel), and shows another
 * machine every later time (after a sign-out).
 */
export function startLoginStage() {
  if (started) { showMachine(document.getElementById('loginArt')); return; }
  if (!matchMedia('(min-width: 901px)').matches) return;
  const art = document.getElementById('loginArt');
  if (!art) return;
  started = true;

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const lay = layoutWord(WORD);
  const centres = lay.letters.map((l) => l.x + l.w / 2);
  const k = lay.letters.map(() => BASE);
  let goal = k.slice();

  art.innerHTML = `<svg class="lg-xray"></svg>
    <p class="lg-foot">© ${new Date().getFullYear()} BECQ Radiological Service Provider LLP</p>
    <div class="lg-stage">
      <div class="lg-name">
        <div class="lg-head">
          <img class="lg-logo" src="/images/logo-mark-hd.svg" alt="" width="132" height="132">
          <svg class="lg-word" viewBox="0 ${lay.top} ${lay.width} ${lay.bottom - lay.top}" aria-hidden="true"></svg>
        </div>
        <p class="lg-tag">Radiological Service Provider LLP</p>
      </div>
    </div>`;
  showMachine(art);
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

  // Behind it all, soft BECQ blue and green glows in the corners (js/login-glow.js).
  mountGlow(art);

  // The letters rise in once the panel is on screen.
  requestAnimationFrame(() => requestAnimationFrame(() => art.classList.add('lg-shown')));
}
