// A styled dropdown over a native <select>. The select stays (hidden) as the source of truth,
// so existing code keeps reading select.value and listening for 'change'.
let seq = 0;
const CHEVRON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

export function niceSelect(select) {
  if (!select || select.dataset.nice) return;
  select.dataset.nice = '1';
  const id = `nsel-${++seq}`;
  const wrap = document.createElement('div');
  wrap.className = 'nsel';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'nsel-btn';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', id);
  button.innerHTML = `<span class="nsel-val"></span><span class="nsel-chev">${CHEVRON}</span>`;
  const list = document.createElement('ul');
  list.className = 'nsel-list';
  list.id = id;
  list.setAttribute('role', 'listbox');
  list.tabIndex = -1;
  list.hidden = true;
  if (select.getAttribute('aria-label')) list.setAttribute('aria-label', select.getAttribute('aria-label'));
  select.before(wrap);
  // The button comes first so the surrounding <label> opens the menu when its text is clicked.
  wrap.append(button, list, select);
  select.hidden = true;
  select.tabIndex = -1;

  const opts = [...select.options];
  list.innerHTML = opts.map((o, i) => `<li role="option" id="${id}-${i}" data-i="${i}"><span>${o.textContent.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])}</span>${CHECK}</li>`).join('');
  const items = [...list.children];
  let active = 0;

  const sync = () => {
    $val().textContent = select.options[select.selectedIndex]?.textContent || '';
    items.forEach((li, i) => li.setAttribute('aria-selected', String(i === select.selectedIndex)));
  };
  const $val = () => button.firstElementChild;
  const mark = (i) => {
    active = Math.max(0, Math.min(items.length - 1, i));
    items.forEach((li, n) => li.classList.toggle('on', n === active));
    list.setAttribute('aria-activedescendant', items[active].id);
    items[active].scrollIntoView({ block: 'nearest' });
  };
  const open = () => {
    if (!list.hidden) return;
    list.hidden = false;
    wrap.classList.add('open');
    button.setAttribute('aria-expanded', 'true');
    mark(select.selectedIndex);
    list.focus();
    document.addEventListener('pointerdown', outside, true);
  };
  const close = (refocus) => {
    if (list.hidden) return;
    list.hidden = true;
    wrap.classList.remove('open');
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
    if (refocus) button.focus();
  };
  const outside = (event) => { if (!wrap.contains(event.target)) close(false); };
  const choose = (i) => {
    const changed = select.selectedIndex !== i;
    select.selectedIndex = i;
    sync();
    close(true);
    if (changed) select.dispatchEvent(new Event('change', { bubbles: true }));
  };

  button.addEventListener('click', () => (list.hidden ? open() : close(true)));
  button.addEventListener('keydown', (event) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) { event.preventDefault(); open(); }
  });
  list.addEventListener('keydown', (event) => {
    const keys = { ArrowDown: active + 1, ArrowUp: active - 1, Home: 0, End: items.length - 1 };
    if (event.key in keys) { event.preventDefault(); mark(keys[event.key]); }
    else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(active); }
    else if (event.key === 'Escape') { event.preventDefault(); close(true); }
    else if (event.key === 'Tab') close(false);
  });
  list.addEventListener('pointermove', (event) => {
    const li = event.target.closest('li');
    if (li && Number(li.dataset.i) !== active) mark(Number(li.dataset.i));
  });
  list.addEventListener('click', (event) => {
    const li = event.target.closest('li');
    if (li) choose(Number(li.dataset.i));
  });
  // A <label> forwards clicks on its other content to the button; handle that once, ourselves.
  wrap.closest('label')?.addEventListener('click', (event) => {
    if (button.contains(event.target)) return;
    event.preventDefault();
    if (!wrap.contains(event.target)) button.click();
  });
  select.addEventListener('change', sync);
  sync();
}
