/* One hover card for the whole app: shows details on mouse hover or keyboard focus, never instead of a click. */
import { ApiError, esc, skeleton } from './core.js';

const OPEN_AFTER = 220;
const CLOSE_AFTER = 160;
let card = null;
let owner = null;
let opening;
let closing;

export function closeHover() {
  clearTimeout(opening);
  clearTimeout(closing);
  if (card) card.remove();
  card = null;
  owner = null;
}

function place(rect, x) {
  const gap = 10;
  const { offsetWidth: w, offsetHeight: h } = card;
  const below = rect.bottom + gap + h <= innerHeight - 8;
  const above = rect.top - gap - h >= 8;
  const top = below ? rect.bottom + gap : above ? rect.top - gap - h : Math.max(8, innerHeight - h - 8);
  const left = Math.min(Math.max(8, x - w / 2), innerWidth - w - 8);
  card.style.top = `${top}px`;
  card.style.left = `${left}px`;
}

async function show(trigger, content, x, y = null) {
  closeHover();
  owner = trigger;
  card = document.createElement('div');
  card.id = 'hover';
  card.setAttribute('role', 'tooltip');
  document.body.append(card);
  const mine = card;
  // Beside something tall, such as a month column, the card opens next to the mouse instead of far below.
  const rect = () => {
    const r = trigger.getBoundingClientRect();
    return y !== null && r.height > 120 ? { top: y - 14, bottom: y + 14 } : r;
  };
  mine.addEventListener('pointerenter', () => clearTimeout(closing));
  mine.addEventListener('pointerleave', later);
  mine.addEventListener('click', (e) => { if (e.target.closest('a')) closeHover(); });
  const made = content(trigger);
  if (made instanceof Promise) {
    mine.innerHTML = skeleton(3);
    place(rect(), x);
    let html;
    try { html = await made; } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      html = `<p class="sub">${esc(error.message)}</p>`;
    }
    if (card !== mine) return;
    mine.innerHTML = html;
  } else {
    mine.innerHTML = made;
  }
  place(rect(), x);
}

function later() {
  clearTimeout(closing);
  closing = setTimeout(closeHover, CLOSE_AFTER);
}

/** Shows `content(trigger)` (HTML or a promise of it) for every element matching `selector` inside `root`. */
export function hoverCards(root, selector, content) {
  root.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const trigger = e.target.closest(selector);
    if (!trigger || !root.contains(trigger)) return;
    clearTimeout(closing);
    if (trigger === owner) return;
    clearTimeout(opening);
    const { clientX: x, clientY: y } = e;
    // Moving between neighbours while a card is open switches at once.
    opening = setTimeout(() => { if (trigger.isConnected) show(trigger, content, x, y); }, card ? 60 : OPEN_AFTER);
  });
  root.addEventListener('pointerout', (e) => {
    const trigger = e.target.closest(selector);
    if (!trigger || trigger.contains(e.relatedTarget)) return;
    clearTimeout(opening);
    later();
  });
  root.addEventListener('focusin', (e) => {
    const trigger = e.target.closest(selector);
    if (!trigger || !e.target.matches(':focus-visible')) return;
    const r = e.target.getBoundingClientRect();
    show(trigger, content, r.left + r.width / 2);
  });
  root.addEventListener('focusout', (e) => { if (e.target.closest(selector)) later(); });
}

// Covers a trigger that was redrawn under the mouse and so never reports that the mouse left it.
document.addEventListener('pointerover', (e) => { if (card && !card.contains(e.target) && !(owner.isConnected && owner.contains(e.target))) later(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeHover(); });
window.addEventListener('hashchange', closeHover);
document.addEventListener('scroll', (e) => { if (card && !card.contains(e.target)) closeHover(); }, true);
document.addEventListener('click', (e) => { if (card && !card.contains(e.target)) closeHover(); });

/** Keeps answers for a short while, so moving the mouse over a list does not ask the server again and again. */
export function remember(load, ms = 30000) {
  const kept = new Map();
  return (key) => {
    const hit = kept.get(key);
    if (hit && Date.now() - hit.at < ms) return hit.value;
    const value = load(key);
    kept.set(key, { at: Date.now(), value });
    value.catch(() => kept.delete(key));
    return value;
  };
}
