// QA reminders by WhatsApp and mail: the send dialog used by the ULR register (one row or the ticked rows) and the
// Scheduler's renewal list, each module's message templates, the progress of a send, and the WhatsApp link (QR) in
// Settings → Messaging.

import { $, $$, badge, busy, empty, esc, field, fmtTime, get, input, modal, post, put, select, textarea, toast } from '../core.js';
import { qrSvg } from '../qr.js';
import '../../css/reminders.css';

const CHANNEL = { WHATSAPP: 'WhatsApp', MAIL: 'Mail' };
const STATUS = { QUEUED: ['Waiting', 'grey'], SENT: ['Sent', 'green'], FAILED: ['Failed', 'red'], SKIPPED: ['Skipped', 'amber'] };

/**
 * Opens the send dialog for machines.
 * @param {{module: 'ULR'|'RENEWAL', equipmentIds: number[], itemIds?: Record<number, number>, channels?: string[], label?: string}} target
 */
export async function openReminder({ module, equipmentIds, itemIds = {}, channels = ['WHATSAPP'], label = '' }) {
  const ids = [...new Set(equipmentIds)];
  if (!ids.length) return;
  let templates;
  try { templates = (await get(`/api/reminders/templates?module=${module}`)).items; } catch (error) { toast(error.message, 'bad'); return; }
  const pick = (channel) => templates.filter((t) => t.channel === channel)
    .map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('');
  modal({
    title: ids.length === 1 ? `Send reminder${label ? ': ' + label : ''}` : `Send reminders to ${ids.length} machines`,
    submit: ids.length === 1 ? 'Send' : `Send ${ids.length} reminders`,
    body: `<div class="f wide" data-field="channels"><label>Send by</label><div class="rm-channels">
        ${Object.entries(CHANNEL).map(([k, l]) => `<label class="tick"><input type="checkbox" name="channel" value="${k}"${channels.includes(k) ? ' checked' : ''}> ${l}</label>`).join('')}</div>
        <div class="err" role="alert"></div></div>` +
      field('waTemplate', 'WhatsApp template', select('waTemplate', pick('WHATSAPP'))) +
      field('mailTemplate', 'Mail template', select('mailTemplate', pick('MAIL'))) +
      `<div class="f wide"><label>Preview${ids.length > 1 ? ' (first machine)' : ''}</label><div class="rm-preview" data-preview>Loading…</div>
        <div class="hint">${ids.length > 1 ? 'Each machine gets its own details. WhatsApp messages go out a few seconds apart.' : 'Sent to the contact on record for this client.'}</div></div>`,
    onSubmit: async () => {
      const chosen = $$('#modal input[name=channel]:checked').map((c) => c.value);
      const r = await post('/api/reminders/send', { module, equipmentIds: ids, itemIds, channels: chosen,
        templates: { WHATSAPP: Number($('#modal #f-waTemplate').value) || null, MAIL: Number($('#modal #f-mailTemplate').value) || null } });
      toast(`${r.queued} reminder${r.queued === 1 ? '' : 's'} queued${r.skipped ? `, ${r.skipped} skipped` : ''}`);
      showProgress(r.batchId);
    }
  });
  const preview = async () => {
    const box = $('#modal [data-preview]');
    if (!box) return;
    const chosen = $$('#modal input[name=channel]:checked').map((c) => c.value);
    if (!chosen.length) { box.innerHTML = '<span class="sub">Choose WhatsApp, mail or both.</span>'; return; }
    const parts = await Promise.all(chosen.map((channel) => post('/api/reminders/preview', { module, equipmentId: ids[0], channel,
      templateId: Number($(channel === 'WHATSAPP' ? '#modal #f-waTemplate' : '#modal #f-mailTemplate').value) || null })
      .then((p) => ({ channel, ...p })).catch((e) => ({ channel, toProblem: e.message }))));
    box.innerHTML = parts.map((p) => `<div class="rm-msg"><b>${CHANNEL[p.channel]}</b> ${p.to ? `to <span class="mono">${esc(p.to)}</span>` : `<span class="rm-warn">${esc(p.toProblem)}</span>`}
      ${p.subject ? `<div class="sub">Subject: ${esc(p.subject)}</div>` : ''}${p.body ? `<pre>${esc(p.body)}</pre>` : ''}</div>`).join('');
  };
  $$('#modal input[name=channel], #modal select').forEach((el) => el.addEventListener('change', preview));
  preview();
}

/** A small panel that follows a send until every reminder is sent, failed or skipped, with Retry for failures. */
export function showProgress(batchId) {
  let panel = $('#rm-progress');
  if (!panel) {
    panel = document.createElement('aside');
    panel.id = 'rm-progress';
    document.body.append(panel);
  }
  let timer;
  const draw = async () => {
    let r;
    try { r = await get(`/api/reminders/batches/${batchId}`); } catch (error) { panel.innerHTML = `<p>${esc(error.message)}</p>`; return; }
    const count = (s) => r.items.filter((x) => x.status === s).length;
    const waiting = count('QUEUED');
    panel.innerHTML = `<header><b>Reminders</b><span class="sub">${count('SENT')} sent · ${waiting} waiting · ${count('FAILED')} failed · ${count('SKIPPED')} skipped</span>
        <button type="button" class="btn sm ghost" data-close aria-label="Close">×</button></header>
      <ul>${r.items.map((x) => `<li><span>${esc(x.institute)} · ${esc(x.serialNo)} · ${CHANNEL[x.channel]}</span>${badge(...STATUS[x.status])}
        ${x.error ? `<small>${esc(x.error)}</small>` : ''}</li>`).join('')}</ul>
      ${count('FAILED') ? '<button type="button" class="btn sm" data-retry>Retry failed</button>' : ''}`;
    $('[data-close]', panel).addEventListener('click', () => { clearTimeout(timer); panel.remove(); });
    const retry = $('[data-retry]', panel);
    if (retry) retry.addEventListener('click', () => busy(retry, async () => { await post(`/api/reminders/batches/${batchId}/retry`); draw(); }));
    if (waiting) timer = setTimeout(draw, 3000);
  };
  draw();
}

/** WhatsApp and mail buttons for one machine; greyed out when the client has no number or mail on record. */
export function sendButtons(x, icons) {
  const off = (cls, icon, why) => `<span class="ulr-rm ${cls} off" title="${why}" aria-label="${why}">${icon}</span>`;
  const on = (cls, icon, channel, why) => `<button type="button" class="ulr-rm ${cls}" data-send-reminder="${x.equipmentId}" data-item="${x.id ?? ''}"
    data-channel="${channel}" data-label="${esc(x.serialNo || '')}" title="${esc(why)}" aria-label="${esc(why)}">${icon}</button>`;
  return `<span class="ulr-remind">${x.contactPhone ? on('wa', icons.wa, 'WHATSAPP', `Send WhatsApp reminder to ${x.contactPhone}`) : off('wa', icons.wa, 'No mobile number on record')}${
    x.contactEmail ? on('mail', icons.mail, 'MAIL', `Send mail reminder to ${x.contactEmail}`) : off('mail', icons.mail, 'No email on record')}</span>`;
}

/** Opens the send dialog when a button made by sendButtons is clicked inside root. */
export function wireSendButtons(root, module) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-send-reminder]');
    if (!b) return;
    const id = Number(b.dataset.sendReminder);
    openReminder({ module, equipmentIds: [id], itemIds: b.dataset.item ? { [id]: Number(b.dataset.item) } : {}, channels: [b.dataset.channel], label: b.dataset.label });
  });
}

/** "Last reminded" for the machines on screen: fills each [data-last-reminded="<equipment id>"]. */
export async function showLastReminded(root) {
  const cells = $$('[data-last-reminded]', root);
  if (!cells.length) return;
  let last;
  try { last = await get('/api/reminders/last?equipmentIds=' + [...new Set(cells.map((c) => c.dataset.lastReminded))].join(',')); } catch (_) { return; }
  cells.forEach((c) => {
    const l = last[c.dataset.lastReminded];
    c.textContent = l ? `Reminded ${fmtTime(l.sentAt)} (${CHANNEL[l.channel]})` : '';
  });
}

/* ---------- Settings → Messaging ---------- */

export async function messagingSettings(host) {
  const s = await get('/api/reminders/status');
  const wa = s.whatsapp.status;
  const WA = { NOT_SET_UP: ['Not set up on the server', 'grey'], OFFLINE: ['WhatsApp service not running', 'red'], STARTING: ['Starting…', 'amber'],
    NEEDS_QR: ['Scan the QR code to link', 'amber'], CONNECTED: ['Linked', 'green'], DISCONNECTED: ['Disconnected', 'red'], ERROR: ['Error', 'red'] };
  host.innerHTML = `<section class="rm-card"><h3>WhatsApp</h3>
      <p>${badge(...(WA[wa] || [wa, 'grey']))}${s.whatsapp.number ? ` <span class="mono">+${esc(s.whatsapp.number)}</span>` : ''} · ${s.sentToday} of ${s.whatsappPerDay} sent today</p>
      ${s.qr ? `<div class="rm-qr">${qrSvg(s.qr)}<p>On BECQ's phone: WhatsApp → Settings → Linked devices → Link a device, then scan this code. It changes every 20 seconds; this page refreshes it.</p></div>` : ''}
      ${s.whatsapp.error ? `<p class="rm-warn">${esc(s.whatsapp.error)}</p>` : ''}
      <p class="sub">Messages are sent through a linked WhatsApp account. Bulk messages go out 8–15 seconds apart, at most ${s.whatsappPerDay} a day, to lower the risk of WhatsApp blocking the number.</p>
      <form class="rm-test" data-test="WHATSAPP">${input('waTo', '', 'placeholder="Mobile number for a test" maxlength="20" inputmode="tel"')}<button class="btn">Send test</button></form></section>
    <section class="rm-card"><h3>Mail</h3>
      <p>${s.mail.configured ? `${badge('Set up', 'green')} from <span class="mono">${esc(s.mail.from)}</span>` : badge('Not set up on the server (MAIL_HOST, MAIL_USERNAME, MAIL_PASSWORD)', 'grey')}</p>
      <form class="rm-test" data-test="MAIL">${input('mailTo', '', 'type="email" placeholder="Email for a test" maxlength="200"')}<button class="btn">Send test</button></form></section>
    <p class="sub">Message templates are kept in each module: ULR → Message templates, and Scheduler → Renewal Reminder → Message templates.</p>`;
  $$('[data-test]', host).forEach((f) => f.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('button', f), async () => { await post('/api/reminders/test', { channel: f.dataset.test, to: $('input', f).value }); toast('Test message sent'); });
  }));
  const reload = () => messagingSettings(host);
  // While a QR code is showing, keep it fresh until the phone is linked.
  if (wa === 'NEEDS_QR' || wa === 'STARTING') setTimeout(() => { if (host.isConnected) reload(); }, 15000);
}

/** A module's message templates: listed, edited and added from that module's own page. */
export async function openTemplates(module, title) {
  const t = await get(`/api/reminders/templates?module=${module}`);
  modal({
    title: `Message templates · ${title}`, submit: 'Close', onSubmit: async () => {},
    body: `<p class="sub">Placeholders: ${Object.entries(t.placeholders).map(([k, d]) => `<code title="${esc(d)}">{${esc(k)}}</code>`).join(' ')}</p>
      <div class="rm-templates">${t.items.map((x) => `<div class="rm-template"><b>${CHANNEL[x.channel]} · ${esc(x.name)}</b>${x.subject ? `<div class="sub">${esc(x.subject)}</div>` : ''}<pre>${esc(x.body)}</pre>
        <button type="button" class="btn sm" data-edit="${x.id}">Edit</button></div>`).join('') || empty('No templates yet')}</div>
      <button type="button" class="btn" data-add>Add template</button>`
  });
  const again = () => openTemplates(module, title);
  $$('#modal [data-edit]').forEach((b) => b.addEventListener('click', () => templateDialog(module, t.items.find((x) => String(x.id) === b.dataset.edit), again)));
  $('#modal [data-add]').addEventListener('click', () => templateDialog(module, null, again));
}

function templateDialog(module, x, reload) {
  modal({
    title: x ? `Edit template: ${x.name}` : 'Add template', submit: 'Save',
    body: (x ? '' : field('channel', 'Channel', select('channel', '<option value="WHATSAPP">WhatsApp</option><option value="MAIL">Mail</option>'))) +
      field('name', 'Name', input('name', x ? x.name : '', 'maxlength="80"'), { required: true }) +
      field('subject', 'Mail subject', input('subject', x ? x.subject : '', 'maxlength="200"'), { hint: 'Used for mail only', wide: true }) +
      field('body', 'Message', textarea('body', x ? x.body : '', 'rows="9" maxlength="4000"'), { required: true, wide: true }),
    onSubmit: async (v) => {
      const body = { module, channel: x ? x.channel : v.channel, name: v.name, subject: v.subject || '', body: $('#modal #f-body').value };
      if (x) await put(`/api/reminders/templates/${x.id}`, body); else await post('/api/reminders/templates', body);
      toast('Template saved');
      reload();
    }
  });
}
