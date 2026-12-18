/*
 * Client Feedback: the answers clients give on BECQ's Google Form, read straight from the form's responses sheet.
 * Every column of the sheet is shown as it is, newest answer first. The server reads the sheet again once a day;
 * Refresh reads it at once. An administrator connects the sheet in Settings → Security.
 */
import { $, busy, debounce, empty, esc, get, pageHead, table, toast } from '../core.js';
import { load } from './shared.js';

export function feedbackPage(box) {
  return load(box, async () => draw(box, await get('/api/feedback')));
}

/** Google's "Timestamp" column holds date and time ("12/10/2026 23:50:58"); the list shows the date only. */
const isTimestamp = (header) => /^timestamp$/i.test(String(header).trim());
const cell = (header, value) => (isTimestamp(header) ? String(value).split(' ')[0] : value);

function draw(box, data) {
  if (!data.configured) {
    box.innerHTML = pageHead('Client Feedback') + empty('Feedback sheet not connected',
    data.canEdit ? '<a class="btn pri" href="#settings/security">Open Settings</a>' : '');
    return;
  }
  box.innerHTML = pageHead('Client Feedback', '<button type="button" class="btn" data-refresh>Refresh</button>') +
    `<div class="filters"><input type="search" data-q placeholder="Search the answers" aria-label="Search">
      <span class="sub" data-count></span><span class="sub fb-when" data-when></span></div><div class="wide-list fb-list" data-list></div>`;

  let current = data;
  const list = $('[data-list]', box);
  const search = $('[data-q]', box);
  const render = () => {
    const words = search.value.trim().toLowerCase();
    const rows = words ? current.rows.filter((r) => r.join(' ').toLowerCase().includes(words)) : current.rows;
    $('[data-count]', box).textContent = `${rows.length} of ${current.rows.length}`;
    $('[data-when]', box).textContent = current.fetchedAt
      ? `Updated ${new Date(current.fetchedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : '';
    list.innerHTML = current.error ? empty(current.error)
      : !current.rows.length ? empty('No answers yet')
      : !rows.length ? empty('Nothing matches the search')
      : table(current.headers.map((h) => esc(h)),
        rows.map((r) => `<tr>${current.headers.map((h, i) => `<td>${esc(cell(h, r[i] ?? ''))}</td>`).join('')}</tr>`));
  };
  render();
  search.addEventListener('input', debounce(render, 150));

  const button = $('[data-refresh]', box);
  button.addEventListener('click', () => busy(button, async () => {
    current = await get('/api/feedback?fresh=true');
    render();
    toast(current.error || 'Feedback updated', current.error ? 'bad' : '');
  }));
}
