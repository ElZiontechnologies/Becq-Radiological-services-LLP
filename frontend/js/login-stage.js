/**
 * The sign-in page's left panel: a QA engineer at one X-ray machine at a time.
 * Each machine stays 10 seconds, then cross-fades to the next. The order is shuffled once
 * and kept in localStorage, so every sign-in carries on from a new machine instead of
 * starting on the same one. Only the current and the next image are loaded.
 */
const COUNT = 26;
const HOLD_MS = 10000;
const KEY = 'becq.loginArt';
const src = (n) => `/images/login/t${String(n).padStart(2, '0')}.webp`;

let started = false;

/** The saved order and position, or a fresh shuffle. */
function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && Array.isArray(s.order) && s.order.length === COUNT && Number.isInteger(s.at)) return s;
  } catch { /* fall through */ }
  const order = Array.from({ length: COUNT }, (_, i) => i + 1);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { order, at: -1 };
}

function saveState(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode: fine */ }
}

/** Starts the show the first time the sign-in page appears (desktop only; phones hide the panel). */
export function startMachineShow() {
  if (started || !matchMedia('(min-width: 901px)').matches) return;
  const art = document.getElementById('loginArt');
  if (!art) return;
  started = true;

  const state = loadState();
  const layers = [0, 1].map(() => {
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    art.append(img);
    return img;
  });
  let front = 0;
  const preload = new Image();

  function show() {
    state.at = (state.at + 1) % COUNT;
    saveState(state);
    const next = layers[1 - front];
    next.onload = () => {
      next.classList.add('on');
      layers[front].classList.remove('on');
      front = 1 - front;
      // Warm the cache for the one after.
      preload.src = src(state.order[(state.at + 1) % COUNT]);
    };
    next.src = src(state.order[state.at]);
  }

  show();
  let timer = setInterval(show, HOLD_MS);
  // Pause while the tab is hidden or the app is open (the sign-in page is display:none then).
  document.addEventListener('visibilitychange', () => {
    clearInterval(timer);
    if (!document.hidden) timer = setInterval(show, HOLD_MS);
  });
}
