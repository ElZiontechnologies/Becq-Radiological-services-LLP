/* QR codes. A code holds a link, not the details, so a sticker printed once always opens the latest saved details. */
import { esc, icon } from './core.js';
import { qrcode } from './vendor/qrcode.js';

export const machineScan = (id) => `${location.origin}/#equipment-register/${id}/scan`;
export const clientScan = (id) => `${location.origin}/#client-dashboard/${id}/scan`;

/** A QR code as one SVG path, so it needs no inline style and prints sharp at any size. */
export function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let path = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += `M${c + 4} ${r + 4}h1v1h-1z`;
  return `<svg class="qr" viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${n + 8}" height="${n + 8}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

const local = ['localhost', '127.0.0.1'].includes(location.hostname);

/** The QR panel of a client or machine page. */
export const qrBox = (url, open, action = '') => `<aside class="qr-box">${qrSvg(url)}<small>Scan for live details. Changes you save show here at once.</small>
  ${local ? `<small class="warn">${icon('alert')} This code points to this computer. Print stickers from the live site.</small>` : ''}
  ${action}<a class="btn" href="${esc(open)}">Preview scan</a></aside>`;
