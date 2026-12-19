/*
 * Approvals (administrators): every suggested change to client data waits here, and nothing changes until it is
 * decided. One card asks one question in a plain sentence; cards that ask the same thing are grouped so they can be
 * approved together. Decisions can be undone for 7 days under Decided.
 */
import '../../css/approvals.css';
import { $, $$, badge, busy, empty, esc, fmtTime, get, options, pageHead, plural, post, toast } from '../core.js';

const KINDS = { CATEGORY: 'Type from the name', NEW_CATEGORY: 'New type', DUPLICATE: 'Same client?', NEW_CLIENT: 'New client' };

export function approvalsPage(box, me, to) {
  if (me.role !== 'ADMIN') {
    box.innerHTML = pageHead('Approvals') + empty('Only an administrator decides approvals.');
    return;
  }
  const decided = to.params[0] === 'decided';
  box.innerHTML = pageHead('Approvals', decided ? '' : '<button type="button" class="btn" data-check>Check client types</button>',
    'Suggested changes to client data wait here. Nothing changes until you decide.') +
    `<div class="tabs"><a href="#approvals" class="${decided ? '' : 'on'}">Waiting</a><a href="#approvals/decided" class="${decided ? 'on' : ''}">Decided</a></div>
    <div class="ap-kinds" data-kinds></div><div data-cards></div>`;
  const state = { kind: '' };
  const draw = () => (decided ? drawDecided(box, state, draw) : drawWaiting(box, state, draw));
  $('[data-check]', box)?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
    const r = await post('/api/approvals/check-categories', {});
    toast(r.moves || r.newTypes ? `${plural(r.moves, 'client')} to look at, ${plural(r.newTypes, 'new type')} suggested` : 'Every client is in the type its name suggests');
    await draw();
  }));
  draw();
}

/** The kind chips over the cards, with how many wait of each. */
function kindChips(box, state, counts, draw) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  $('[data-kinds]', box).innerHTML = [['', 'All', total], ...Object.entries(KINDS).map(([k, l]) => [k, l, counts[k] || 0])]
    .filter(([k, , n]) => !k || n).map(([k, l, n]) =>
      `<button type="button" class="ap-kind${state.kind === k ? ' on' : ''}" data-kind="${k}">${esc(l)}<b>${n}</b></button>`).join('');
  $$('[data-kind]', box).forEach((b) => b.addEventListener('click', () => { state.kind = b.dataset.kind; draw(); }));
}

const decide = (ids, decision, choice = '') => post('/api/approvals/decide', { ids, decision, choice });

/** After a decision: says how it went, then draws the cards again. */
async function after(r, draw, what) {
  if (r.failed.length) toast(`${plural(r.done, 'card')} ${what}. ${r.failed.length} could not be: ${r.failed[0].error}`, 'bad');
  else toast(`${plural(r.done, 'card')} ${what}`);
  await draw();
}

async function drawWaiting(box, state, draw) {
  const { items, pending } = await get('/api/approvals' + (state.kind ? `?kind=${state.kind}` : ''));
  kindChips(box, state, pending, draw);
  const host = $('[data-cards]', box);
  if (!items.length) {
    host.innerHTML = empty('Nothing waits for you. New suggestions appear here.');
    return;
  }
  const types = state.types || (state.types = await get('/api/clients/folders'));
  const typeOptions = Object.fromEntries(types.map((t) => [t.code, t.name]));
  // Cards asking the same thing (move to the same type) sit together.
  const groups = new Map();
  items.forEach((a) => {
    const key = a.groupKey || `one:${a.id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  });
  host.innerHTML = [...groups.values()].map((cards) => (cards[0].kind === 'CATEGORY' ? moveGroup(cards, typeOptions)
    : cards[0].kind === 'NEW_CATEGORY' ? newTypeCard(cards[0], typeOptions)
      : cards[0].kind === 'NEW_CLIENT' ? (cards[0].payload.matches?.length ? sameCard(cards[0], typeOptions) : addGroup(cards, typeOptions))
        : updateGroup(cards))).join('');
  wireWaiting(host, draw);
  wireImports(host, draw);
}

/** "Move these clients to Hospital?": each row ticked, untick any that should stay. */
function moveGroup(cards, typeOptions) {
  const to = cards[0].payload.toName;
  return `<section class="ap-card" data-group>
    <header><span class="ap-q">Move ${cards.length === 1 ? 'this client' : `these ${cards.length} clients`} to <b>${esc(to)}</b>?</span>
      <small>Their names have a ${esc(to)} word. Untick any that should stay where they are.</small></header>
    <ul class="ap-rows">${cards.map((a) => `<li class="ap-row" data-id="${a.id}" tabindex="0" title="Keys: 1 move, 2 keep">
      <label class="check"><input type="checkbox" data-tick checked aria-label="Move ${esc(a.payload.clientName)}"></label>
      <a href="#client-dashboard/${a.payload.clientId}" target="_blank" rel="noopener" class="ap-name">${esc(a.payload.clientName)}${a.payload.city ? `<small>${esc(a.payload.city)}</small>` : ''}</a>
      <span class="ap-move">${badge(a.payload.fromName || 'No type')}<i aria-hidden="true">→</i>${badge(a.payload.toName, 'green')}</span>
      <span class="ap-why">${a.reasons.map((r) => `<span class="ap-chip">${esc(r)}</span>`).join('')}</span>
      <select data-other aria-label="Another type for ${esc(a.payload.clientName)}">${options(typeOptions, '', 'Or move to…')}</select>
      <button type="button" class="btn sm pri" data-one="APPROVE">Move</button>
      <button type="button" class="btn sm" data-one="REJECT">Keep</button>
    </li>`).join('')}</ul>
    ${cards.length > 1 ? `<footer><button type="button" class="btn pri" data-all="APPROVE">Move ticked</button>
      <button type="button" class="btn" data-all="REJECT">Keep ticked as they are</button></footer>` : ''}
  </section>`;
}

/** "No Dental type yet": make it, or send the category to a type there is. */
function newTypeCard(a, typeOptions) {
  const list = a.payload.clients;
  return `<section class="ap-card ap-new" data-id="${a.id}">
    <header><span class="ap-q">There is no <b>${esc(a.payload.category)}</b> type yet. Make one?</span>
      <small>${plural(list.length, 'client')} ${list.length === 1 ? 'has' : 'have'} a ${esc(a.payload.category)} word in the name. Nothing is moved yet: after this you choose which clients go in.</small></header>
    <ul class="ap-names">${list.slice(0, 8).map((c) => `<li>${esc(c.name)}${c.city ? ` <small>${esc(c.city)}</small>` : ''} <span class="ap-chip">${esc(c.word)}</span></li>`).join('')}
      ${list.length > 8 ? `<li class="ap-more">and ${list.length - 8} more</li>` : ''}</ul>
    <footer><button type="button" class="btn pri" data-new="CREATE">Make type ${esc(a.payload.category)}</button>
      <span class="ap-or">or</span><select data-use aria-label="Use a type there is">${options(typeOptions, '', 'Use a type there is…')}</select>
      <button type="button" class="btn" data-new="USE">Use it</button>
      <button type="button" class="btn ghost" data-new="REJECT">Not needed</button></footer>
  </section>`;
}

/* ---------- Rows from a client import ---------- */

/** The file's details for a row, as label and value pairs, only those it has. */
const ROW_FIELDS = [['address', 'Address'], ['district', 'District'], ['pin', 'PIN'], ['phone', 'Mobile'], ['email', 'Email'],
  ['gstin', 'GSTIN'], ['elora', 'eLORA ID'], ['rso', 'Licensee'], ['contact', 'Contact'], ['srf', 'SRF']];
const rowFacts = (a) => {
  const r = a.payload.row || {};
  const pick = (k) => r[k] ?? Object.entries(r).find(([h]) => h.toLowerCase().replace(/[^a-z]/g, '') === k)?.[1];
  return ROW_FIELDS.map(([k, l]) => [l, pick(k)]).filter(([, v]) => v);
};
const place = (a) => [a.payload.check.city, a.payload.check.state].filter(Boolean).join(', ');

/** The Type a new row goes into: the name's suggestion when that Type exists, else the import's. */
function typeFor(a, typeOptions) {
  const s = a.payload.suggestion;
  if (s?.folderCode && typeOptions[s.folderCode]) return s.folderCode;
  return Object.keys(typeOptions).find((code) => typeOptions[code] === a.payload.check.folder) || '';
}
const suggestionChip = (a) => {
  const s = a.payload.suggestion;
  if (!s) return '<span class="ap-chip">No type word in the name: choose one</span>';
  return `<span class="ap-chip">Name has “${esc(s.word)}”${s.folderCode ? '' : ` · no ${esc(s.category)} type yet`}</span>`;
};
const typeSelect = (a, typeOptions) => `<select data-type aria-label="Type for ${esc(a.payload.check.name)}">${options(typeOptions, typeFor(a, typeOptions), 'Choose a type')}</select>`;

/** New clients from a file that look like nobody registered: add them, each in its Type. */
function addGroup(cards, typeOptions) {
  return `<section class="ap-card" data-add-group>
    <header><span class="ap-q">Add ${cards.length === 1 ? 'this new client' : `these ${cards.length} new clients`}?</span>
      <small>From ${esc(cards[0].source || 'an import')}. None of them looks like a client already registered. Check the Type of each, untick any to leave out.</small></header>
    <ul class="ap-rows">${cards.map((a) => `<li class="ap-row ap-add" data-id="${a.id}" tabindex="0" title="Keys: 1 add, 2 leave out">
      <label class="check"><input type="checkbox" data-tick checked aria-label="Add ${esc(a.payload.check.name)}"></label>
      <span class="ap-name">${esc(a.payload.check.name)}<small>${esc(place(a) || 'no place')}</small></span>
      <span class="ap-why">${suggestionChip(a)}</span>
      ${typeSelect(a, typeOptions)}
      <button type="button" class="btn sm pri" data-add>Add</button>
      <button type="button" class="btn sm" data-leave>Leave out</button>
    </li>`).join('')}</ul>
    ${cards.length > 1 ? `<footer><button type="button" class="btn pri" data-add-all>Add ticked</button>
      <button type="button" class="btn" data-leave-all>Leave out ticked</button></footer>` : ''}
  </section>`;
}

/** A new row that may be a registered client: file and app side by side. */
function sameCard(a, typeOptions) {
  const facts = rowFacts(a);
  return `<section class="ap-card ap-same" data-id="${a.id}">
    <header><span class="ap-q">Is <b>${esc(a.payload.check.name)}</b> a new client, or one already registered?</span>
      <small>From ${esc(a.source || 'an import')}.</small></header>
    <div class="ap-sides">
      <div class="ap-side"><small>In the file</small><b>${esc(a.payload.check.name)}</b><span>${esc(place(a) || 'no place')}</span>
        <dl>${facts.map(([l, v]) => `<div><dt>${esc(l)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
        <div class="ap-side-act">${typeSelect(a, typeOptions)}<button type="button" class="btn" data-add>New client: add it</button></div></div>
      ${a.payload.matches.map((m) => `<div class="ap-side ap-them"><small>Registered · Client ID ${esc(m.clientCode)}</small>
        <a href="#client-dashboard/${m.id}" target="_blank" rel="noopener"><b>${esc(m.name)}</b></a>
        <span>${esc([m.city, m.district, m.pin].filter(Boolean).join(', ') || 'no place')}${m.active ? '' : ' · inactive'}</span>
        <span class="ap-why">${m.reasons.map((r) => `<span class="ap-chip${m.sure ? ' sure' : ''}">${esc(r)}</span>`).join('')}</span>
        <div class="ap-side-act"><button type="button" class="btn pri" data-same="${m.id}">Same client: fill its empty details</button></div></div>`).join('')}
    </div>
    <footer><button type="button" class="btn ghost" data-leave>Leave this row out</button></footer>
  </section>`;
}

/** Rows the importer chose to fill or update a registered client with. */
function updateGroup(cards) {
  const fill = cards[0].payload.check.action === 'fill';
  return `<section class="ap-card" data-update-group>
    <header><span class="ap-q">${fill ? 'Fill the empty details of' : 'Update'} ${cards.length === 1 ? 'this registered client' : `these ${cards.length} registered clients`} from the file?</span>
      <small>From ${esc(cards[0].source || 'an import')}. ${fill ? 'Only what the client has empty is filled; nothing it has changes.' : 'The file’s details replace the client’s; what the file leaves blank stays.'}</small></header>
    <ul class="ap-rows">${cards.map((a) => `<li class="ap-row ap-upd" data-id="${a.id}" tabindex="0" title="Keys: 1 approve, 2 leave out">
      <label class="check"><input type="checkbox" data-tick checked aria-label="Approve ${esc(a.payload.check.name)}"></label>
      <span class="ap-name">${esc(a.payload.check.existing || a.payload.check.name)}<small>${esc(place(a))}</small></span>
      <span class="ap-why">${(a.payload.check.fills || []).map((f) => `<span class="ap-chip">${esc(f)}</span>`).join('') || (fill ? '<span class="ap-chip">Nothing to fill</span>' : '')}</span>
      <button type="button" class="btn sm pri" data-upd>Approve</button>
      <button type="button" class="btn sm" data-leave>Leave out</button>
    </li>`).join('')}</ul>
    ${cards.length > 1 ? `<footer><button type="button" class="btn pri" data-upd-all>Approve ticked</button>
      <button type="button" class="btn" data-leave-all>Leave out ticked</button></footer>` : ''}
  </section>`;
}

/** Decides rows one after another (each with its own Type), then says how it went. */
async function each(rows, decisionOf, draw, what) {
  let done = 0;
  const failed = [];
  for (const row of rows) {
    const [decision, choice] = decisionOf(row);
    const r = await decide([Number(row.dataset.id)], decision, choice);
    done += r.done;
    failed.push(...r.failed);
  }
  await after({ done, failed }, draw, what);
}

function wireImports(host, draw) {
  const ticked = (card) => $$('.ap-row', card).filter((row) => $('[data-tick]', row).checked);
  const add = (row) => {
    const type = $('[data-type]', row).value;
    if (!type) { toast('Choose the Type first', 'bad'); $('[data-type]', row).focus(); return null; }
    return ['ADD', type];
  };
  const run = (button, rows, decisionOf, what) => {
    if (!rows.length) { toast('Tick at least one row', 'bad'); return; }
    const plans = rows.map(decisionOf);
    if (plans.some((p) => !p)) return;
    busy(button, () => each(rows, (row) => plans[rows.indexOf(row)], draw, what));
  };
  $$('[data-add-group], [data-update-group]', host).forEach((card) => {
    const yes = card.matches('[data-add-group]') ? add : () => ['APPROVE', ''];
    const word = card.matches('[data-add-group]') ? 'added' : 'approved';
    $$('.ap-row', card).forEach((row) => {
      $('[data-add], [data-upd]', row).addEventListener('click', (e) => run(e.currentTarget, [row], yes, word));
      $('[data-leave]', row).addEventListener('click', (e) => run(e.currentTarget, [row], () => ['REJECT', ''], 'left out'));
      row.addEventListener('keydown', (e) => {
        if (e.target !== row) return;
        if (e.key === '1') run($('[data-add], [data-upd]', row), [row], yes, word);
        if (e.key === '2') run($('[data-leave]', row), [row], () => ['REJECT', ''], 'left out');
      });
    });
    $('[data-add-all], [data-upd-all]', card)?.addEventListener('click', (e) => run(e.currentTarget, ticked(card), yes, word));
    $('[data-leave-all]', card)?.addEventListener('click', (e) => run(e.currentTarget, ticked(card), () => ['REJECT', ''], 'left out'));
  });
  $$('.ap-same', host).forEach((card) => {
    const one = (button, decision, choice) => busy(button, async () => after(await decide([Number(card.dataset.id)], decision, choice), draw,
      decision === 'SAME' ? 'filled into the registered client' : decision === 'ADD' ? 'added' : 'left out'));
    $('[data-add]', card).addEventListener('click', (e) => {
      const plan = add(card);
      if (plan) one(e.currentTarget, ...plan);
    });
    $$('[data-same]', card).forEach((b) => b.addEventListener('click', () => one(b, 'SAME', b.dataset.same)));
    $('[data-leave]', card).addEventListener('click', (e) => one(e.currentTarget, 'REJECT', ''));
  });
}

function wireWaiting(host, draw) {
  $$('[data-group]', host).forEach((group) => {
    const rowsOf = () => $$('.ap-row', group);
    const one = (row, decision) => {
      const other = $('[data-other]', row).value;
      const button = $(`[data-one="${decision}"]`, row);
      busy(button, async () => after(await decide([Number(row.dataset.id)], decision, decision === 'APPROVE' ? other : ''), draw,
        decision === 'APPROVE' ? 'moved' : 'kept as they are'));
    };
    rowsOf().forEach((row) => {
      $$('[data-one]', row).forEach((b) => b.addEventListener('click', () => one(row, b.dataset.one)));
      // 1 moves, 2 keeps: a long list goes quickly from the keyboard.
      row.addEventListener('keydown', (e) => {
        if (e.target !== row) return;
        if (e.key === '1') one(row, 'APPROVE');
        if (e.key === '2') one(row, 'REJECT');
      });
    });
    $$('[data-all]', group).forEach((b) => b.addEventListener('click', () => {
      const ids = rowsOf().filter((row) => $('[data-tick]', row).checked).map((row) => Number(row.dataset.id));
      if (!ids.length) { toast('Tick at least one client', 'bad'); return; }
      busy(b, async () => after(await decide(ids, b.dataset.all), draw, b.dataset.all === 'APPROVE' ? 'moved' : 'kept as they are'));
    }));
  });
  $$('.ap-new', host).forEach((card) => $$('[data-new]', card).forEach((b) => b.addEventListener('click', () => {
    const choice = $('[data-use]', card).value;
    if (b.dataset.new === 'USE' && !choice) { toast('Choose the type to use', 'bad'); $('[data-use]', card).focus(); return; }
    busy(b, async () => after(await decide([Number(card.dataset.id)], b.dataset.new, choice), draw,
      b.dataset.new === 'REJECT' ? 'set aside' : 'done. The clients are listed to move'));
  })));
}

/* ---------- Decided ---------- */

/** One line saying what was asked and what was decided. */
function sentence(a) {
  const p = a.payload;
  if (a.kind === 'CATEGORY') {
    return a.status === 'APPROVED'
      ? `<b>${esc(p.clientName)}</b> moved from ${esc(p.fromName || 'no type')} to ${esc(a.result?.type === p.toCode ? p.toName : 'another type')}`
      : `<b>${esc(p.clientName)}</b> kept in ${esc(p.fromName || 'no type')} (not moved to ${esc(p.toName)})`;
  }
  if (a.kind === 'NEW_CATEGORY') {
    return a.status === 'REJECTED' ? `No <b>${esc(p.category)}</b> type made`
      : a.result?.made ? `Type <b>${esc(p.category)}</b> made` : `<b>${esc(p.category)}</b> names go into an existing type`;
  }
  const name = esc(p.check?.name || '');
  if (a.status === 'REJECTED') return `<b>${name}</b> left out of the import`;
  if (a.kind === 'NEW_CLIENT') {
    return a.result?.same ? `<b>${name}</b> was a registered client: its empty details filled` : `<b>${name}</b> added as a new client (${esc(a.result?.clientCode || '')})`;
  }
  return `<b>${esc(p.check?.existing || name)}</b> ${p.check?.action === 'fill' ? 'had empty details filled' : 'updated'} from the file`;
}

async function drawDecided(box, state, draw) {
  const { items } = await get('/api/approvals?open=false' + (state.kind ? `&kind=${state.kind}` : ''));
  $('[data-kinds]', box).innerHTML = '';
  const host = $('[data-cards]', box);
  if (!items.length) {
    host.innerHTML = empty('No decisions yet.');
    return;
  }
  host.innerHTML = `<ul class="ap-log">${items.map((a) => `<li>
    ${badge(a.status === 'APPROVED' ? 'Approved' : 'Not approved', a.status === 'APPROVED' ? 'green' : 'grey')}
    <span class="ap-what">${sentence(a)}<small>${esc(a.decidedBy || 'a former user')} · ${esc(fmtTime(a.decidedAt))}${a.source ? ` · from ${esc(a.source)}` : ''}</small></span>
    ${a.canUndo ? `<button type="button" class="btn sm" data-undo="${a.id}">Undo</button>` : ''}</li>`).join('')}</ul>`;
  $$('[data-undo]', host).forEach((b) => b.addEventListener('click', () => busy(b, async () => {
    await post(`/api/approvals/${b.dataset.undo}/undo`, {});
    toast('Undone. The card is waiting again');
    await draw();
  })));
}
