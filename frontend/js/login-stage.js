/**
 * The sign-in page's left panel: the X-ray machines BECQ tests, shown one by one.
 * The front machine is big, the next and previous ones wait smaller at the sides,
 * and the deck moves on each time the progress line under the caption fills.
 * Hovering the panel pauses it. Only the machines near the front are loaded.
 */
const MACHINES = [
  ['Cath lab', 'indigo'], ['Mobile C-Arm', 'orange'], ['Fixed radiography', 'purple'],
  ['Mammography', 'pink'], ['Mobile radiography', 'green'], ['Fixed radiography', 'blue'],
  ['BMD (DEXA)', 'indigo'], ['OPG', 'orange'], ['OPG', 'purple'],
  ['Fixed radiography', 'pink'], ['Mobile C-Arm', 'green'], ['Mobile C-Arm', 'blue'],
  ['Dental IOPA', 'indigo'], ['CBCT', 'orange'], ['Mobile radiography', 'purple'],
  ['Cath lab', 'pink'], ['Cath lab', 'green'], ['Mobile C-Arm', 'blue'],
  ['BMD (DEXA)', 'indigo'], ['CBCT', 'orange'], ['OPG', 'purple'],
  ['Fixed radiography', 'pink'], ['Mammography', 'green'], ['Fixed radiography', 'blue'],
  ['CBCT', 'indigo'], ['Fixed radiography', 'orange']
].map(([name, tone], i) => ({ name, tone, src: `/images/machines/m${String(i + 1).padStart(2, '0')}.webp` }));

/** A random order where two machines in a row never share a colour or a name. */
function shuffled(list) {
  const left = [...list];
  for (let i = left.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [left[i], left[j]] = [left[j], left[i]];
  }
  const out = [left.shift()];
  while (left.length) {
    const prev = out[out.length - 1];
    const k = left.findIndex((m) => m.tone !== prev.tone && m.name !== prev.name);
    out.push(left.splice(k < 0 ? 0 : k, 1)[0]);
  }
  return out;
}

let built = false;

/**
 * Builds the deck the first time the sign-in page shows. While the app is open the page
 * is display:none, which also halts its animations, so nothing moves on behind the app.
 */
export function startMachineShow() {
  // Phones hide the panel (styles.css, max-width 900px): load no machines there.
  if (built || !matchMedia('(min-width: 901px)').matches) return;
  built = true;
  build();
}

function build() {
  const root = document.getElementById('machineShow');
  const deck = document.getElementById('deck');
  const fill = document.getElementById('mcFill');
  const order = shuffled(MACHINES);
  const cards = order.map((m) => {
    const fig = document.createElement('figure');
    fig.className = 'mc';
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    fig.append(img);
    deck.append(fig);
    return fig;
  });
  let at = 0;

  // The slot each card sits in, counted from the front one: -2..2 show, the rest wait off stage.
  function place() {
    const n = order.length;
    cards.forEach((fig, i) => {
      let d = (i - at + n) % n;
      if (d > n / 2) d -= n;
      const slot = Math.abs(d) <= 2 ? String(d) : d === -3 ? 'out' : 'wait';
      fig.dataset.slot = slot;
      const img = fig.firstChild;
      if (!img.src && d >= -2 && d <= 3) img.src = order[i].src;
    });
    const m = order[at];
    root.dataset.tone = m.tone;
    document.getElementById('mcName').textContent = m.name;
    document.getElementById('mcCount').textContent = `${String(at + 1).padStart(2, '0')} / ${n}`;
    // Restart the scan, the stamp, the caption and the progress line for the new machine.
    root.classList.remove('run');
    void root.offsetWidth;
    root.classList.add('run');
  }

  function step(by) {
    at = (at + by + order.length) % order.length;
    place();
  }

  fill.addEventListener('animationend', () => step(1));
  root.querySelectorAll('[data-step]').forEach((b) =>
    b.addEventListener('click', () => step(Number(b.dataset.step))));
  place();
}
