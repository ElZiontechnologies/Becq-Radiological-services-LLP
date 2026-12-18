/* Full-page form: sections on the left, the form in the middle, a live preview on the right. */
import { $, $$, busy, esc, formValues, icon, toast } from '../core.js';
import { go } from './shared.js';

/* ---------- Unsaved changes ---------- */

/** The studio form on screen: its address, and whether something was typed since it opened or was saved. */
let guard = null;
const unsaved = () => guard && guard.dirty && guard.form.isConnected;
/** True while a full-page form holds typing not saved yet (the phone's edge menu then waits for the finger to lift). */
export const hasUnsaved = () => Boolean(unsaved());

// Registered before app.js renders on hashchange, so a "stay" can stop the new page from being drawn.
window.addEventListener('hashchange', (e) => {
  if (!unsaved()) return;
  if (confirm('Leave without saving? What you typed will be lost.')) { guard = null; return; }
  e.stopImmediatePropagation();
  history.replaceState(null, '', guard.hash);
});
window.addEventListener('beforeunload', (e) => {
  if (unsaved()) e.preventDefault();
});

/** A page that saves in its own way says so, so leaving it afterwards does not ask about unsaved changes. */
export const markSaved = (form) => { if (guard && guard.form === form) guard = null; };

/** The form's HTML: the sections with Save and Cancel. */
export const studioForm = (sections, save, back) => `<form class="form crm-form" novalidate>${sections}<div class="form-actions"><button class="btn pri">${esc(save)}</button><a class="btn" href="${esc(back)}">Cancel</a></div></form>`;

/** Saves with `save(values)`, says `done(saved)` and opens the saved record under `path`. */
export function onSave(form, { path, save, done }) {
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const button = $('.form-actions .btn.pri', form);
    busy(button, async () => {
      // A spinner from the start, then a tick for a moment before the saved record opens.
      button.classList.add('working');
      const saved = await save(formValues(form));
      if (guard && guard.form === form) guard = null;
      button.classList.replace('working', 'saved');
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) await new Promise((ok) => setTimeout(ok, 650));
      button.classList.remove('saved');
      toast(done(saved));
      go(`${path}/${saved.id}`);
    }, form);
  });
}

/** The preview's label and value lines; a grey bar stands for what is still empty. */
export const previewLines = (rows) => `<dl>${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value ? esc(value) : '<span class="blank"></span>'}</dd></div>`).join('')}</dl>`;

/**
 * Turns the crm-form already drawn in `box` into a full-page studio.
 * `preview()` returns the preview's HTML and is called again after every change.
 */
export function studio(box, { eyebrow, title, back, preview, side = null }) {
  const form = $('form', box);
  const mine = { form, hash: location.hash, dirty: false };
  guard = mine;
  form.addEventListener('input', () => { mine.dirty = true; });
  box.classList.add('studio-page');
  form.classList.add('studio');

  const sections = $$('fieldset', form);
  const actions = $('.form-actions', form);
  const top = document.createElement('header');
  top.className = 'st-top';
  top.innerHTML = `<a class="btn quiet grey" href="${esc(back)}" aria-label="Close">${icon('close')}</a><div><small>${esc(eyebrow)}</small><h2>${esc(title)}</h2></div>`;
  top.append(actions);

  const nav = document.createElement('nav');
  nav.className = 'st-nav';
  nav.setAttribute('aria-label', 'Sections');
  nav.innerHTML = sections.map((s, i) => `<button type="button" data-go="${i}"><i>${i + 1}</i><span>${esc($('legend', s).textContent)}</span></button>`).join('');

  const main = document.createElement('div');
  main.className = 'st-main';
  main.append(...sections);

  const aside = document.createElement('aside');
  aside.className = 'st-side';
  aside.innerHTML = '<small>Live preview</small><div class="st-card" aria-live="off"></div>';
  if (side) aside.append(side);

  form.replaceChildren(top, nav, main, aside);

  const buttons = $$('[data-go]', nav);
  let pinned = 0;
  buttons.forEach((b, i) => b.addEventListener('click', () => {
    pinned = Date.now() + 900;
    mark(i);
    sections[i].scrollIntoView({ behavior: 'smooth', block: 'start' });
    const first = $('input:not([disabled]), select, textarea', sections[i]);
    if (first) first.focus({ preventScroll: true });
  }));
  const mark = (at) => buttons.forEach((b, i) => {
    b.classList.toggle('on', i === at);
    if (i === at) b.setAttribute('aria-current', 'step');
    else b.removeAttribute('aria-current');
  });
  mark(0);
  form.addEventListener('focusin', (e) => {
    const at = sections.findIndex((s) => s.contains(e.target));
    if (at >= 0) mark(at);
  });
  // The list follows the scrolling: the section being read is the last one whose top has risen past a line that moves
  // down the page as it is scrolled, from just under the header at the top to the bottom edge at the end, so even a
  // short last section is reached. A click on the list picks its section itself, so the scrolling that the click causes
  // does not change it.
  let frame = 0;
  const follow = () => {
    frame = 0;
    if (Date.now() < pinned) return;
    const area = box.getBoundingClientRect();
    const room = box.scrollHeight - box.clientHeight;
    const progress = room > 0 ? Math.min(1, box.scrollTop / room) : 1;
    const line = area.top + 140 + (area.height - 140) * progress;
    let at = 0;
    sections.forEach((s, i) => { if (s.getBoundingClientRect().top <= line) at = i; });
    mark(at);
  };
  box.addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(follow); }, { passive: true });

  const card = $('.st-card', aside);
  const refresh = () => {
    card.innerHTML = preview();
    // A section is ticked once everything marked * in it is filled.
    sections.forEach((s, i) => {
      const needed = $$('.f', s).filter((f) => !f.hidden && $('label i', f)).map((f) => $('input, select, textarea', f));
      buttons[i].classList.toggle('done', needed.length > 0 && needed.every((el) => el && el.value.trim() !== ''));
    });
  };
  form.addEventListener('input', refresh);
  form.addEventListener('change', refresh);
  refresh();
  return refresh;
}

/** Circle that fills to `percent`. Uses SVG attributes because the CSP refuses style="". */
export const ring = (percent, label) => `<svg class="ring" viewBox="0 0 44 44" role="img" aria-label="${esc(label)}"><circle cx="22" cy="22" r="18" fill="none" stroke="#eef0f2" stroke-width="4"/><circle cx="22" cy="22" r="18" fill="none" stroke="#18181b" stroke-width="4" stroke-linecap="round" pathLength="100" stroke-dasharray="${percent} 100" transform="rotate(-90 22 22)"/><text x="22" y="26" text-anchor="middle">${percent}</text></svg>`;
