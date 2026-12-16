// A styled button over a native <select> (dashboard filters). The select stays (hidden) as the source of truth, so
// existing code keeps reading select.value and listening for 'change'. The list is the app's one dropdown card
// (select-pop.js), hung from the button.
import { openSelect } from '../select-pop.js';

const CHEVRON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

export function niceSelect(select) {
  if (!select || select.dataset.nice) return;
  select.dataset.nice = '1';
  const wrap = document.createElement('div');
  wrap.className = 'nsel';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'nsel-btn';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  if (select.getAttribute('aria-label')) button.setAttribute('aria-label', select.getAttribute('aria-label'));
  button.innerHTML = `<span class="nsel-val"></span><span class="nsel-chev">${CHEVRON}</span>`;
  select.before(wrap);
  // The button comes first so the surrounding <label> opens the menu when its text is clicked.
  wrap.append(button, select);
  select.hidden = true;
  select.tabIndex = -1;

  const sync = () => { button.firstElementChild.textContent = select.options[select.selectedIndex]?.textContent || ''; };
  const show = () => { openSelect(select, button); wrap.classList.toggle('open', button.getAttribute('aria-expanded') === 'true'); };
  // The card's own key handling takes over while it is open; these only open it.
  button.addEventListener('click', show);
  button.addEventListener('keydown', (event) => {
    if (button.getAttribute('aria-expanded') === 'true') return;
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) { event.preventDefault(); show(); }
  });
  new MutationObserver(() => wrap.classList.toggle('open', button.getAttribute('aria-expanded') === 'true'))
    .observe(button, { attributes: true, attributeFilter: ['aria-expanded'] });
  // A <label> forwards clicks on its other content to the button; handle that once, ourselves.
  wrap.closest('label')?.addEventListener('click', (event) => {
    if (button.contains(event.target)) return;
    event.preventDefault();
    if (!wrap.contains(event.target)) button.click();
  });
  select.addEventListener('change', sync);
  sync();
}
