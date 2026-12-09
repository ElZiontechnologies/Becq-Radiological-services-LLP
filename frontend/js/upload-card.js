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

/** A small picture of an image file, drawn on a canvas (no URL is made, so nothing is read as markup). */
function thumbnail(file) {
  const canvas = document.createElement('canvas');
  canvas.className = 'upc-thumb';
  canvas.width = 80;
  canvas.height = 80;
  const paint = canvas.getContext('2d');
  paint.fillStyle = '#fff';
  paint.fillRect(0, 0, 80, 80);
  createImageBitmap(file).then((bitmap) => {
    const scale = Math.min(76 / bitmap.width, 76 / bitmap.height);
    const w = bitmap.width * scale;
    const h = bitmap.height * scale;
    paint.drawImage(bitmap, (80 - w) / 2, (80 - h) / 2, w, h);
    bitmap.close();
  }).catch(() => { /* an unreadable picture just stays blank */ });
  return canvas;
}

/** Makes every card under root work. Dropping or choosing a file fires the input's own change event. */
export function wireUploadCards(root) {
  root.querySelectorAll('[data-upc]').forEach((card) => {
    const input = card.querySelector('input[type=file]');
    const zone = card.querySelector('.upc-drop');
    const list = card.querySelector('.upc-list');

    const el = (tag, className, text) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const icon = (markup) => {
      const holder = document.createElement('template');
      holder.innerHTML = markup; // fixed markup of this file, never user text
      return holder.content.firstElementChild;
    };
    /** One file row, built from nodes so a file name can never be read as HTML. */
    const item = (file, kept) => {
      const li = el('li', `upc-item${kept ? ' kept' : ''}`);
      if (!kept && /^image\//.test(file.type)) {
        li.append(thumbnail(file));
      } else {
        li.append(el('span', 'upc-type', (file.name.split('.').pop() || 'file').slice(0, 4).toUpperCase()));
      }
      const meta = el('span', 'upc-meta');
      meta.append(el('b', '', file.name), el('small', '', kept ? 'Current file' : `${size(file.size)} · Ready to upload`));
      li.append(meta);
      if (!kept) {
        const remove = el('button', 'upc-remove');
        remove.type = 'button';
        remove.dataset.remove = '';
        remove.setAttribute('aria-label', `Remove ${file.name}`);
        remove.append(icon(CROSS));
        li.append(icon(CHECK), remove);
      }
      return li;
    };
    const draw = () => {
      const chosen = input.files && input.files[0];
      const kept = card.dataset.current;
      list.replaceChildren(...(chosen ? [item(chosen, false)] : kept ? [item({ name: kept, size: 0, type: '' }, true)] : []));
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
