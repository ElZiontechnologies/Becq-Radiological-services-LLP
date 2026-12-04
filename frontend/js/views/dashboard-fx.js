/* Dashboard motion: count-up numbers, chart draw-in, card tilt and spotlight, and the hero clock.
   Everything here only decorates markup the dashboard already drew; with reduced motion it does nothing. */

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));

/** Counts a KPI from 0 to the number it shows, keeping its ₹ sign, grouping and decimals. */
function countUp(el, delay) {
  const text = el.textContent;
  const match = text.match(/\d[\d,]*(?:\.\d+)?/);
  if (!match) return;
  const target = Number(match[0].replace(/,/g, ''));
  if (!Number.isFinite(target) || target === 0) return;
  const decimals = (match[0].split('.')[1] || '').length;
  const format = new Intl.NumberFormat('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const duration = 1100;
  let start;
  el.textContent = text.replace(match[0], format.format(0));
  const step = (now) => {
    if (!el.isConnected) return;
    start ??= now + delay;
    const t = Math.max(0, now - start) / duration;
    el.textContent = text.replace(match[0], format.format(target * ease(t)));
    if (t < 1) requestAnimationFrame(step);
    else el.textContent = text;
  };
  requestAnimationFrame(step);
}

/** Draws donut segments round the ring, one after another. */
function drawDonuts(host) {
  host.querySelectorAll('.dash-donut').forEach((donut) => {
    donut.querySelectorAll('.dash-segment').forEach((segment, i) => {
      const [arc, length] = (segment.getAttribute('stroke-dasharray') || '').split(' ').map(Number);
      if (!Number.isFinite(arc) || !Number.isFinite(length)) return;
      segment.animate([{ strokeDasharray: `0 ${length}` }, { strokeDasharray: `${arc} ${length}` }],
        { duration: 900, delay: 150 + i * 180, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    });
  });
}

/** Lines in the trend charts trace themselves in. */
function drawLines(host) {
  host.querySelectorAll('.dash-line').forEach((line) => line.setAttribute('pathLength', '1'));
}

/** Gives each card and panel its place in the entrance sequence. */
function stagger(host) {
  host.querySelectorAll('.dash-kpi').forEach((el, i) => el.style.setProperty('--i', i));
  host.querySelectorAll('.dash-grid > .dash-panel').forEach((el, i) => el.style.setProperty('--i', i + 3));
}

/** Runs after every draw. `first` is the first draw of the page: only then do cards rise in and numbers count. */
export function enhance(host, { first }) {
  drawLines(host);
  if (calm()) return;
  stagger(host);
  host.classList.toggle('fx-enter', first);
  drawDonuts(host);
  if (first) host.querySelectorAll('.dash-kpi-value').forEach((el, i) => countUp(el, 200 + i * 90));
}

/** Spotlight that follows the pointer on cards and panels, and a gentle 3D tilt on KPI cards. Wire once per page. */
export function interactive(root) {
  root.addEventListener('click', (event) => {
    const toggle = event.target.closest('[data-stack-toggle]');
    if (!toggle) return;
    const open = toggle.closest('.dash-stack').classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(open));
  });
  if (calm()) return;
  heroWords(root);
  root.addEventListener('pointermove', (event) => {
    const card = event.target.closest('.dash-kpi, .dash-panel, .dash-hero');
    if (!card) return;
    const box = card.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    card.style.setProperty('--mx', `${x}px`);
    card.style.setProperty('--my', `${y}px`);
    if (card.classList.contains('dash-kpi') && event.pointerType === 'mouse') {
      const rx = (0.5 - y / box.height) * 5;
      const ry = (x / box.width - 0.5) * 6;
      card.style.transform = `perspective(700px) rotateX(${rx}deg) rotateY(${ry}deg) translateY(-3px)`;
    }
  });
  root.addEventListener('pointerout', (event) => {
    const card = event.target.closest('.dash-kpi');
    if (card && !card.contains(event.relatedTarget)) card.style.transform = '';
  });
}

/** The greeting's words rise in one after another. Built from text nodes, so nothing is parsed as HTML. */
function heroWords(root) {
  const title = root.querySelector('.dash-hero h2');
  if (!title) return;
  const words = title.textContent.split(' ');
  title.setAttribute('aria-label', title.textContent);
  title.replaceChildren(...words.flatMap((word, i) => {
    const span = document.createElement('span');
    span.className = 'w';
    span.setAttribute('aria-hidden', 'true');
    span.style.animationDelay = `${120 + i * 110}ms`;
    span.textContent = word;
    return i ? [document.createTextNode(' '), span] : [span];
  }));
}

/** Ticks the hero clock every second (Indian time) until the page is left. */
export function startClock(root) {
  const clock = root.querySelector('[data-clock]');
  if (!clock) return;
  const format = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
  const tick = () => {
    if (!clock.isConnected) { clearInterval(timer); return; }
    clock.textContent = format.format(new Date());
  };
  const timer = setInterval(tick, 1000);
  tick();
}
