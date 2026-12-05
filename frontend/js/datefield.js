/* Date fields in day / month / year. The browser's own date box shows mm/dd/yyyy or dd/mm/yyyy depending on its
   language, and a swapped day and month would put a QA date months off. So every <input type=date> gets a text box
   in front of it that reads and types dd/mm/yyyy, with a calendar button that opens the browser's picker.

   The real date input stays in the form, under the text box: it keeps its name, id, value (ISO, as before), min, max
   and required, and it still fires input and change. So forms, filters and tests that use it need no change. */
import '../css/datefield.css';
import { maskDmy, parseDmy, toDmy } from './dmy.js';

const VALUE = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
const CALENDAR = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';

/** The words a screen reader should say for the field: its label, without the required star. */
function nameOf(real) {
  if (real.getAttribute('aria-label')) return real.getAttribute('aria-label');
  const label = (real.id && document.querySelector(`label[for="${CSS.escape(real.id)}"]`)) || real.closest('label');
  const words = label ? [...label.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE || n.tagName === 'SPAN').map((n) => n.textContent).join(' ') : '';
  return words.replace(/\*/g, '').replace(/\s+/g, ' ').trim() || 'Date';
}

function enhance(real) {
  real.dataset.dmy = '';
  const box = document.createElement('span');
  box.className = 'dmy';
  const text = document.createElement('input');
  text.type = 'text';
  text.className = 'dmy-text';
  text.inputMode = 'numeric';
  text.placeholder = 'dd/mm/yyyy';
  text.autocomplete = 'off';
  text.spellcheck = false;
  text.maxLength = 10;
  text.setAttribute('aria-label', `${nameOf(real)} (day / month / year)`);
  const pick = document.createElement('button');
  pick.type = 'button';
  pick.className = 'dmy-pick';
  pick.tabIndex = -1;
  pick.title = 'Open calendar';
  pick.setAttribute('aria-label', 'Open calendar');
  pick.innerHTML = CALENDAR;

  real.replaceWith(box);
  box.append(text, real, pick);
  real.classList.add('dmy-real');
  real.tabIndex = -1;

  // The text box follows the real value, however it changes: typed here, picked, set by code or filled by a test.
  let quiet = false;
  const show = () => {
    if (quiet) return;
    text.value = toDmy(VALUE.get.call(real));
    text.removeAttribute('aria-invalid');
  };
  Object.defineProperty(real, 'value', {
    configurable: true,
    get() { return VALUE.get.call(this); },
    set(v) { VALUE.set.call(this, v); show(); }
  });
  const send = (iso, type) => {
    quiet = true;
    if (VALUE.get.call(real) !== iso) VALUE.set.call(real, iso);
    real.dispatchEvent(new Event(type, { bubbles: true }));
    quiet = false;
  };
  real.addEventListener('input', show);
  real.addEventListener('change', show);
  real.addEventListener('focus', () => text.focus());

  text.addEventListener('input', () => {
    if (text.selectionStart === text.value.length) text.value = maskDmy(text.value);
    const iso = parseDmy(text.value);
    const now = VALUE.get.call(real);
    // A whole date (or an emptied box) goes through at once; a half-typed one leaves the field empty for now.
    if (iso !== null && iso !== now) send(iso, 'input');
    else if (iso === null && now) send('', 'input');
  });
  text.addEventListener('change', () => {
    const iso = parseDmy(text.value);
    if (iso) text.value = toDmy(iso);
    if (iso === null) text.setAttribute('aria-invalid', 'true');
    else text.removeAttribute('aria-invalid');
    send(iso || '', 'change');
  });

  pick.addEventListener('click', () => {
    try { real.showPicker(); } catch { text.focus(); }
  });

  // Disabled or read-only follows the real field.
  const sync = () => {
    text.disabled = real.disabled;
    text.readOnly = real.readOnly;
    pick.disabled = real.disabled || real.readOnly;
  };
  sync();
  new MutationObserver(sync).observe(real, { attributes: true, attributeFilter: ['disabled', 'readonly'] });
  show();
}

/** Wire once: every date field on the page, now and later (pages, forms, dialogs), is shown as dd/mm/yyyy. */
export function dateFields(root = document.body) {
  const run = () => root.querySelectorAll('input[type=date]:not([data-dmy])').forEach(enhance);
  run();
  new MutationObserver(run).observe(root, { childList: true, subtree: true });
}
