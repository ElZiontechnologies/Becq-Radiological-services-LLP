// Report settings: company details, numbering, fixed text and the images printed on reports (administrators only).
import { api, errorText } from './api.js';
import { $, $$, esc, toast } from './ui.js';

const FIELDS = [
  ['Company', [['companyName', 'Company name', 'full'], ['companyTagline', 'Tagline (printed under the name)', 'full'], ['companyAddress', 'Address', 'full', 'textarea'],
    ['companyPhone', 'Phone'], ['companyEmail', 'Email'], ['companyWebsite', 'Website']]],
  ['Numbering', [['ulrPrefix', 'ULR prefix', 'full', null, 'Everything before the running number, e.g. NABLT0926TN1948826'], ['ulrNext', 'Next ULR running number', '', 'number'],
    ['ulrDigits', 'Digits in the running number', '', 'number'], ['qaPrefix', 'QA test number prefix'], ['qaFrequencyMonths', 'Periodic QA frequency (months)', '', 'number']]],
  ['Report text', [['testStandard', 'QA & RPS test standards (front page)', 'full', 'textarea'], ['signatoryName', 'Authorised signatory name'], ['signatoryTitle', 'Qualification suffix'],
    ['signatoryDesignation', 'Signatory designation', 'full'], ['reportNotes', 'Notes on the front page (one per line)', 'full', 'textarea']]]
];

const IMAGES = [['QR', 'qrImageId', 'NABL QR code', 'Printed on the front page with “Scan QR for BECQ”.'],
  ['SIGNATURE', 'signatureImageId', 'Authorised signature', 'Printed on issued reports only.'],
  ['SEAL', 'sealImageId', 'Company seal', 'Printed on issued reports only.'],
  ['NABL', 'nablImageId', 'NABL logo', 'Printed at the right of the letterhead.']];

export async function renderSettings(el) {
  const r = await api('/api/reports/settings');
  if (!r.ok) { el.innerHTML = `<div class="banner">${esc(errorText(r))}</div>`; return; }
  const s = r.data;
  const field = ([k, label, cls, type, help]) => `<div class="${cls || ''}"><label>${esc(label)}</label>${type === 'textarea'
    ? `<textarea name="${k}" rows="3">${esc(s[k])}</textarea>` : `<input name="${k}" type="${type || 'text'}" value="${esc(s[k])}">`}${help ? `<div class="help">${esc(help)}</div>` : ''}</div>`;

  el.innerHTML = `<div class="card narrow"><div class="bd"><form class="form two" id="settingsForm">
      ${FIELDS.map(([sec, fields]) => `<div class="sec">${esc(sec)}</div>${fields.map(field).join('')}`).join('')}
      <div class="full help">Next ULR: <span class="mono" id="ulrPreview"></span></div>
      <div class="sec">Images printed on reports</div>
      ${IMAGES.map(([kind, idKey, label, help]) => `<div><label>${esc(label)}</label><div class="img-row">${s[idKey] ? `<img src="/api/reports/images/${s[idKey]}" alt="">` : '<span class="img-empty">—</span>'}
        <button type="button" class="btn sm" data-upload="${kind}">${s[idKey] ? 'Replace' : 'Upload'}</button>${s[idKey] ? `<button type="button" class="btn sm ghost danger" data-remove="${kind}">Remove</button>` : ''}</div><div class="help">${esc(help)} PNG or JPEG, under 600 KB.</div></div>`).join('')}
    </form><div class="actions"><button class="btn pri" id="saveSettings">Save changes</button></div></div></div>`;

  const form = $('#settingsForm', el);
  const preview = () => { const f = form.elements; $('#ulrPreview', el).textContent = f.ulrPrefix.value + String(f.ulrNext.value).padStart(+f.ulrDigits.value || 1, '0'); };
  form.oninput = preview;
  preview();

  $('#saveSettings', el).onclick = async () => {
    const body = { ...s };
    FIELDS.flatMap(([, f]) => f).forEach(([k, , , type]) => { body[k] = type === 'number' ? Number(form.elements[k].value) : form.elements[k].value.trim(); });
    const saved = await api('/api/reports/settings', { method: 'PUT', body });
    if (saved.ok) { toast('Settings saved'); renderSettings(el); } else toast(errorText(saved), false);
  };

  $$('[data-upload]', el).forEach((b) => {
    b.onclick = () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png,image/jpeg';
      input.onchange = async () => {
        const file = input.files[0];
        if (!file) return;
        if (file.size > 600 * 1024) { toast('The image must be smaller than 600 KB', false); return; }
        const up = await api('/api/reports/settings/images/' + b.dataset.upload, { method: 'PUT', raw: file });
        if (up.ok) renderSettings(el); else toast(errorText(up), false);
      };
      input.click();
    };
  });
  $$('[data-remove]', el).forEach((b) => {
    b.onclick = async () => {
      const rm = await api('/api/reports/settings/images/' + b.dataset.remove, { method: 'DELETE' });
      if (rm.ok) renderSettings(el); else toast(errorText(rm), false);
    };
  });
}
