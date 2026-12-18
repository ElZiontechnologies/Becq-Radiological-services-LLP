// Report settings: company details, numbering, fixed text and the images printed on reports (administrators only).
import { api, errorText } from './api.js';
import { $, $$, esc, toast } from './ui.js';

// [section, what it is for, fields]; a field is [name, label, width (full | half | third), type, hint].
const FIELDS = [
  ['Company', 'Printed on the letterhead of every report.', [['companyName', 'Company name', 'full'], ['companyTagline', 'Tagline (printed under the name)', 'full'],
    ['companyAddress', 'Address', 'full', 'textarea'], ['companyPhone', 'Phone', 'third'], ['companyEmail', 'Email', 'third'], ['companyWebsite', 'Website', 'third']]],
  ['Numbering', 'How ULR and QA test numbers are made.', [['ulrPrefix', 'ULR prefix', 'full', null, 'Everything before the running number, e.g. NABLT0926TN1948826'],
    ['ulrNext', 'Next ULR running number', 'half', 'number'], ['ulrDigits', 'Digits in the running number', 'half', 'number'],
    ['qaPrefix', 'QA test number prefix', 'half'], ['qaFrequencyMonths', 'Periodic QA frequency (months)', 'half', 'number']]],
  ['Report text', 'Fixed wording on the front page of a report.', [['testStandard', 'QA & RPS test standards (front page)', 'full', 'textarea'],
    ['signatoryName', 'Authorised signatory name', 'half'], ['signatoryTitle', 'Qualification suffix', 'half'],
    ['signatoryDesignation', 'Signatory designation', 'full'], ['reportNotes', 'Notes on the front page (one per line)', 'full', 'textarea']]]
];
const svg = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const MARKS = {
  Company: svg('<path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 21v-5h6v5"/><path d="M9 10h.01M15 10h.01"/>'),
  Numbering: svg('<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>'),
  'Report text': svg('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>'),
  Images: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/>')
};

const IMAGES = [['QR', 'qrImageId', 'NABL QR code', 'Printed on the front page with “Scan QR for BECQ”.'],
  ['SIGNATURE', 'signatureImageId', 'Authorised signature', 'Printed on issued reports only.'],
  ['SEAL', 'sealImageId', 'Company seal', 'Printed on issued reports only.'],
  ['NABL', 'nablImageId', 'NABL logo', 'Printed at the right of the letterhead.']];

export async function renderSettings(el) {
  const r = await api('/api/reports/settings');
  if (!r.ok) { el.innerHTML = `<div class="banner">${esc(errorText(r))}</div>`; return; }
  const s = r.data;
  const field = ([k, label, width, type, help]) => `<div class="rs-f ${width || 'half'}"><label for="rs-${k}">${esc(label)}</label>${type === 'textarea'
    ? `<textarea id="rs-${k}" name="${k}" rows="3">${esc(s[k])}</textarea>` : `<input id="rs-${k}" name="${k}" type="${type || 'text'}" value="${esc(s[k])}">`}${help ? `<div class="help">${esc(help)}</div>` : ''}</div>`;
  // One card per section: its name and what it is for on the left, its fields on the right.
  const section = (title, about, body, extra = '') => `<section class="rs-sec">
      <header class="rs-aside"><span class="rs-mark" aria-hidden="true">${MARKS[title] || ''}</span><h3>${esc(title)}</h3><p>${esc(about)}</p>${extra}</header>
      <div class="rs-fields">${body}</div></section>`;
  const image = ([kind, idKey, label, help]) => `<div class="rs-img${s[idKey] ? ' has' : ''}">
      <div class="rs-img-box">${s[idKey] ? `<img src="/api/reports/images/${s[idKey]}" alt="${esc(label)}">` : '<span class="rs-img-empty" aria-hidden="true">+</span>'}</div>
      <b>${esc(label)}</b><small>${esc(help)}</small>
      <div class="rs-img-acts"><button type="button" class="btn sm" data-upload="${kind}">${s[idKey] ? 'Replace' : 'Upload'}</button>${s[idKey] ? `<button type="button" class="btn sm ghost danger" data-remove="${kind}">Remove</button>` : ''}</div></div>`;

  el.innerHTML = `<form class="form rs" id="settingsForm" novalidate>
      ${FIELDS.map(([title, about, fields]) => section(title, about, fields.map(field).join(''),
        title === 'Numbering' ? '<div class="rs-next"><small>Next ULR</small><b class="mono" id="ulrPreview"></b></div>' : '')).join('')}
      ${section('Images', 'Printed on reports. PNG or JPEG, under 600 KB.', `<div class="rs-imgs">${IMAGES.map(image).join('')}</div>`)}
      <div class="rs-save"><button type="button" class="btn pri" id="saveSettings">Save changes</button></div>
    </form>`;

  const form = $('#settingsForm', el);
  const preview = () => { const f = form.elements; $('#ulrPreview', el).textContent = f.ulrPrefix.value + String(f.ulrNext.value).padStart(+f.ulrDigits.value || 1, '0'); };
  form.oninput = preview;
  preview();

  $('#saveSettings', el).onclick = async () => {
    const body = { ...s };
    FIELDS.flatMap(([, , f]) => f).forEach(([k, , , type]) => { body[k] = type === 'number' ? Number(form.elements[k].value) : form.elements[k].value.trim(); });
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
