/* QR codes. A code holds a link, not the details, so a sticker printed once always opens the latest saved details. */
import { MODALITIES, esc, fmtDate, get, icon, printHtml } from './core.js';
import { scanUrl } from './scanurl.js';
import { qrcode } from './vendor/qrcode.js';

let base = '';

/** Reads the public address once after sign-in (BECQ to confirm, D5). */
export async function loadScanBase() {
  try { base = (await get('/api/crm/settings')).publicBaseUrl || ''; } catch { base = ''; }
}

/** Only machines carry a QR code: it opens the machine's two latest QA reports, after sign in. */
export const machineScan = (id) => scanUrl(base, 'equipment-register', id);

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

/** Without a public address, a page opened locally, by IP or over http would print stickers that point there. */
const risky = () => !base && (location.protocol === 'http:' || /^(localhost|\d+\.\d+\.\d+\.\d+|\[.*\])$/.test(location.hostname));

/** The QR panel of a machine page. */
export const qrBox = (url, open, action = '') => `<aside class="qr-box">${qrSvg(url)}<small>Scan to see this machine's two latest QA reports, after sign in.</small>
  ${risky() ? `<small class="warn">${icon('alert')} This code points to ${esc(location.origin)}. Set the public address (public_base_url) before printing stickers.</small>` : ''}
  ${action}<a class="btn" href="${esc(open)}">Preview scan</a></aside>`;

/** One sticker per machine (as the Equipment Register API lists machines), ready to print and stick on. */
export const printStickers = (machines) => printHtml(`<div class="stickers">${machines.map((m) => `<div class="sticker">${qrSvg(machineScan(m.id))}<div><b>${esc(MODALITIES[m.modality])}</b><span>${esc(m.clientName)}</span><span>S/N ${esc(m.serialNo)}</span><span>Next QA: ${m.nextDueDate ? fmtDate(m.nextDueDate) : 'not on record'}</span></div></div>`).join('')}</div>`);
