/*
 * The upload card used wherever a file is chosen: an icon header, a dashed drop area (drop a file or browse), and the
 * chosen file listed under it with its type or thumbnail, size and a remove button. The real <input type="file"> stays
 * inside, so forms and FormData read it as before. Colours come from the theme, so light and dark both follow.
 */
import '../css/upload-card.css';

const CLOUD = '<svg class="upc-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 16l-4-4-4 4M12 12v9"/><path d="M20.4 18.1A5 5 0 0 0 18 8.7h-1.3A8 8 0 1 0 4 16.3"/></svg>';
const CHECK = '<svg class="upc-ok" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.5"/></svg>';
const CROSS = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const size = (bytes) => {
  if (!bytes) return '0 KB';
  const units = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${parseFloat((bytes / 1024 ** i).toFixed(1))} ${units[i]}`;
};

/** The card's HTML. `current` is the name of a file already kept, shown under the drop area until another is chosen. */
export const uploadCard = ({ id, name, accept, title = 'Upload file', hint = '', current = '', compact = false }) =>
  `<div class="upc${compact ? ' upc-compact' : ''}" data-upc data-current="${esc(current)}">
    <label class="upc-drop" ${id ? `for="${esc(id)}"` : ''}>
      <input ${id ? `id="${esc(id)}"` : ''} name="${esc(name)}" type="file" accept="${esc(accept)}" class="upc-input">
      ${CLOUD}<b>${esc(title)}: choose a file or drag &amp; drop it here.</b>
      ${hint ? `<span class="upc-hint">${esc(hint)}</span>` : ''}
      <span class="upc-browse">Browse File</span>
    </label>
    <ul class="upc-list" aria-live="polite"></ul>
  </div>`;

/** Makes every card under root work. Dropping or choosing a file fires the input's own change event. */
export function wireUploadCards(root) {
  root.querySelectorAll('[data-upc]').forEach((card) => {
    const input = card.querySelector('input[type=file]');
    const zone = card.querySelector('.upc-drop');
    const list = card.querySelector('.upc-list');
    let preview = '';

    const item = (file, kept) => {
      const ext = (file.name.split('.').pop() || 'file').slice(0, 4).toUpperCase();
      const thumb = !kept && /^image\//.test(file.type) ? (preview = URL.createObjectURL(file)) : '';
      return `<li class="upc-item${kept ? ' kept' : ''}">
        ${thumb ? `<img class="upc-thumb" src="${thumb}" alt="">` : `<span class="upc-type">${esc(ext)}</span>`}
        <span class="upc-meta"><b>${esc(file.name)}</b><small>${kept ? 'Current file' : `${size(file.size)} · Ready to upload`}</small></span>
        ${kept ? '' : `${CHECK}<button type="button" class="upc-remove" data-remove aria-label="Remove ${esc(file.name)}">${CROSS}</button>`}</li>`;
    };
    const draw = () => {
      if (preview) { URL.revokeObjectURL(preview); preview = ''; }
      const chosen = input.files && input.files[0];
      const kept = card.dataset.current;
      list.innerHTML = chosen ? item(chosen, false) : kept ? item({ name: kept, size: 0, type: '' }, true) : '';
    };

    input.addEventListener('change', draw);
    list.addEventListener('click', (e) => {
      if (!e.target.closest('[data-remove]')) return;
      input.value = '';
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    ['dragenter', 'dragover'].forEach((type) => zone.addEventListener(type, (e) => { e.preventDefault(); zone.classList.add('over'); }));
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('over');
      const dropped = e.dataTransfer && e.dataTransfer.files[0];
      if (!dropped) return;
      const transfer = new DataTransfer();
      transfer.items.add(dropped);
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    draw();
  });
}
