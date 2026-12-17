/*
 * The SRF screens' buttons: one family, built like the "Mail to client" tile. Each has an icon chip that moves in its own
 * way on hover, a label, and on the large ones a second line and an arrow. Styles are in css/srf.css (.sx).
 */
import { esc } from '../core.js';

export const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;

// Parts marked "draw" are drawn again on hover, "lift" rises or drops, "turn" turns.
const ART = {
  approve: '<path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.500 7-10V6z"/><path class="draw" pathLength="20" d="m8.500 12 2.500 2.500 4.500-5"/>',
  review: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4"/><path d="M14 3v5h5"/><g class="lens"><circle cx="15.500" cy="15.500" r="3.500"/><path d="m18 18 3 3"/></g>',
  back: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  upload: '<path class="lift" d="M12 15V4M7.500 8.500 12 4l4.500 4.500"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  download: '<path class="lift" d="M12 4v11M7.500 10.500 12 15l4.500-4.500"/><path d="M4 20h16"/>',
  form: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path class="draw" pathLength="20" d="M9 13h6M9 17h6"/>',
  check: '<g class="turn"><path d="M20 11a8 8 0 0 0-14-5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14 5l2-2"/><path d="M20 20v-4h-4"/></g>',
  add: '<g class="turn"><path d="M12 5v14M5 12h14"/></g>',
  save: '<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path d="M8 3v5h7"/><path class="draw" pathLength="20" d="m8.500 15 2.500 2.500 4.500-4.500"/>',
  close: '<g class="turn"><path d="m6 6 12 12M18 6 6 18"/></g>'
};

/**
 * A button, or a link when `href` is given. `tone` is green, blue, red or plain; `big` is the full-width tile with a
 * second line. `attrs` carries the data- hooks the page listens on.
 */
export const act = ({ art, title, sub = '', tone = 'plain', big = false, href, attrs = '' }) => {
  const tag = href ? 'a' : 'button';
  const open = href ? `href="${esc(href)}"` : attrs.includes('type=') ? '' : 'type="button"';
  return `<${tag} class="sx ${tone} a-${art}${big ? ' big' : ''}" ${open} ${attrs}><span class="sx-art" aria-hidden="true">${svg(ART[art])}</span>
    <span class="sx-t"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${big ? `<span class="sx-go" aria-hidden="true">${svg('<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>')}</span>` : ''}</${tag}>`;
};
