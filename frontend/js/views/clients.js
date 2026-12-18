/* Client Dashboard: list, form and the client page ("Client 360"). */
import {
  $, $$, CLIENT_TYPES, HEALTH, MODALITIES, NABH, STATES, ago, badge, can, daysBetween, debounce, empty, esc, facts, field,
  fmtDate, formValues, get, icon, input, loadFolders, modal, onClick, options, pageHead, pager, plural, post, put, query,
  searchBox, select, table, textarea, toast, today
} from '../core.js';
import { importOverlay, importWizard } from './importer.js';
import { CLIENT_IMPORT_FIELDS } from '../import-fields.js';
import { ownField, score } from '../import-match.js';
import { hospitalTimeline } from './client-timeline.js';
import { confirmDelete, download, fetchAll, listTools, resizableColumns, rowActions, wireListTools, wireRowActions } from './datatable.js';
import { HEALTH_TONE, addressOf, countsOf, healthOf, initials, joined, mailLink, nabhOf, primaryContact, rsoOf, telLink } from '../domain.js';
import { printStickers } from '../qr.js';
import { PICK_ALL, allowed, bundleCards, exportPicks, filterList, load, pickCell } from './shared.js';
import { onSave, previewLines, ring, studio, studioForm } from './studio.js';
import { SHEETS, arrivedFrom, bySheetOrder, glassFolder, newFolder, wireGlassFolders } from './glass-folders.js';

export function clientsPage(box, { params, query: q }) {
  const [id, action] = params;
  // The office's own folders name the client types on the form and on a client's page.
  const named = (draw) => load(box, async () => { await loadFolders().catch(() => {}); return draw(); });
  if (id === 'new') return named(async () => formPage(box, null, q.get('type'), await get('/api/clients/columns')));
  if (id === 'import') return importPage(box);
  if (id && action === 'edit') return named(async () => formPage(box, await get(`/api/clients/${encodeURIComponent(id)}`), '', await get('/api/clients/columns')));
  // Hospitals no longer carry a QR code (machines do); an old hospital sticker opens the hospital page.
  if (id && action === 'scan') { location.replace(`#client-dashboard/${encodeURIComponent(id)}`); return undefined; }
  if (id) return named(() => clientPage(box, id));
  // Opened straight from a link or a refresh, the folders' names are not here yet.
  return Object.keys(CLIENT_TYPES).length ? listPage(box, q) : named(() => listPage(box, q));
}

/* ---------- List ---------- */

/** The columns of the server's client CSV (ClientCsv), for an export of ticked rows. */
const CLIENT_CSV = [['Client code', 'clientCode'], ['SRF no.', 'srfNo'], ['Name', 'name'], ['Type', 'type'], ['City', 'city'], ['District', 'district'],
  ['State', 'state'], ['PIN', 'pin'], ['Phone', 'phone'], ['Email', 'email'], ['GSTIN', 'gstin'], ['eLORA ID', 'eloraInstituteId'],
  ['Licensee', 'rsoName'], ['Contact person', 'contactName'], ['Contact mobile', 'contactPhone'], ['Contact email', 'contactEmail'],
  ['NABH status', 'nabhStatus'], ['Machines', 'machines'], ['Earliest QA due', 'earliestDue'], ['QA health', 'health'], ['Active', 'active']]
  .map(([label, key]) => [label, (c) => c[key]]);

/* ---------- Types, as folders ---------- */

/** A folder with clients asks where they go (a new folder, when it is the only one); the clients themselves are never deleted. */
function deleteFolder(folder, folders, done) {
  const others = Object.fromEntries(folders.filter((f) => f.code !== folder.code).map((f) => [f.code, f.name]));
  const only = folder.clients > 0 && !Object.keys(others).length;
  let made = ''; // kept, so trying again after an error does not make the folder twice
  modal({
    title: `Delete folder ${folder.name}`, submit: 'Delete folder', danger: true,
    body: folder.clients
      ? `<p class="sub">It holds ${esc(plural(folder.clients, 'client'))}. They are moved, not deleted.</p>` +
        (only ? field('name', 'Move the clients to a new folder', input('name', '', 'maxlength="40" placeholder="New folder name"'), { required: true, hint: 'There is no other folder yet, so this one is made first' })
          : field('moveTo', 'Move the clients to', select('moveTo', options(others, '', 'Choose a folder')), { required: true }))
      : '<p class="sub">The folder is empty.</p>',
    onSubmit: async (v) => {
      if (only && !made) made = (await post('/api/clients/folders', { name: v.name, subtitle: '' })).code;
      await post(`/api/clients/folders/${folder.code}/delete`, { moveTo: made || v.moveTo || '' });
      toast('Folder deleted');
      await done();
    }
  });
}

/**
 * The first screen: only folders, as glass folders with their first clients as file sheets (worst QA health first).
 * The full list of a folder's clients opens from the folder.
 */
/** Tiles on one page of folders: three rows of five. The New folder tile is the last tile of the last page. */
const FOLDERS_PER_PAGE = 15;
/** The page of folders on show, kept while the folders are drawn again (after an import, a rename, a delete). */
let folderPageNo = 1;

async function folderPage(box, header) {
  const folders = await loadFolders({ fresh: true });
  const shown = folders;
  const tiles = shown.length + (can.editClients('CREATE') ? 1 : 0);
  const pages = Math.max(1, Math.ceil(tiles / FOLDERS_PER_PAGE));
  folderPageNo = Math.min(pages, Math.max(1, folderPageNo));
  const from = (folderPageNo - 1) * FOLDERS_PER_PAGE;
  const onPage = shown.slice(from, from + FOLDERS_PER_PAGE);
  const withNew = can.editClients('CREATE') && folderPageNo === pages;
  // Only this page's folders fetch their first clients (the sheets behind the glass).
  const firsts = await Promise.all(onPage.map((f) => f.clients
    ? get('/api/clients' + query({ type: f.code })).then((r) => r.items.sort(bySheetOrder).slice(0, SHEETS)).catch(() => [])
    : []));
  const again = () => folderPage(box, header);
  box.innerHTML = header + `<form class="filters cd-find" role="search">${searchBox('Find a client in any folder: name, city or eLORA ID, then Enter')}</form>
    <div class="gfolders">${onPage.map((f, i) =>
    glassFolder(f, firsts[i], `#client-dashboard?folder=${encodeURIComponent(f.code)}`)).join('')}${withNew ? newFolder() : ''}</div>
    ${pages > 1 ? `<div class="gf-pages">${pager({ total: tiles, page: folderPageNo, pageSize: FOLDERS_PER_PAGE }, { go: 'data-gf-page' })}</div>` : ''}`;
  $$('[data-gf-page]', box).forEach((b) => b.addEventListener('click', () => {
    folderPageNo = Number(b.dataset.gfPage);
    again().then(() => $('.gfolders', box)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }));
  $('.cd-find', box).addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('[data-search]', box).value.trim();
    if (q) location.hash = `#client-dashboard${query({ folder: 'ALL', q })}`;
  });
  // Import from Excel is inside a folder, or in its ··· menu: every row goes into that folder. Done draws the folders again.
  wireGlassFolders($('.gfolders', box), folders, {
    importInto: (code) => openImport($(`.gf[data-folder="${CSS.escape(code)}"] [data-gf-menu]`, box), again, code),
    newFolder: () => createFolder(box, header),
    remove: (f) => deleteFolder(f, folders, again),
    removeEmpty: async (f) => {
      try {
        await post(`/api/clients/folders/${encodeURIComponent(f.code)}/delete`, { moveTo: '' });
        toast('Folder deleted');
      } catch (error) {
        toast(error.message, 'bad');
      }
      await again();
    },
    changed: again
  });
}

function createFolder(box, header) {
  modal({
    title: 'New folder', submit: 'Create folder',
    body: field('name', 'Folder name', input('name', '', 'maxlength="40" placeholder="e.g. Medical college"'), { required: true }) +
      field('subtitle', 'Sub folder name', input('subtitle', '', 'maxlength="60" placeholder="e.g. Coimbatore district"')),
    onSubmit: async (v) => {
      await post('/api/clients/folders', { name: v.name, subtitle: v.subtitle });
      toast('Folder created. Choose it as the Type of a client to put the client in it');
      folderPageNo = Infinity; // the new folder is the last one: show its page
      await folderPage(box, header);
    }
  });
}

function listPage(box, q) {
  // Active and inactive clients are both listed; an inactive one says so under its name.
  const folder = q.get('folder') || q.get('type') || (q.get('q') || q.get('page') ? 'ALL' : '');
  const state = { q: q.get('q') || '', type: folder === 'ALL' ? '' : folder, active: '', page: Number(q.get('page')) || 1 };
  const add = can.editClients('CREATE');
  const change = can.editClients('UPDATE');
  const remove = can.editClients('DELETE');
  const edit = change || remove;
  const addHref = `#client-dashboard/new${state.type ? `?type=${encodeURIComponent(state.type)}` : ''}`;
  const header = pageHead('Client Dashboard', add ? `<a class="btn pri" href="${addHref}" data-new>+ New client</a>` : '');
  // The folders themselves need no New client or Import button: they are inside each folder (and in its ··· menu).
  if (!folder) {
    return load(box, () => folderPage(box, pageHead('Client Dashboard')));
  }
  // Opened from its glass folder: the folder's table unfolds the first time it is drawn.
  let arrive = arrivedFrom(folder);
  box.innerHTML = header + `<p class="cd-open${arrive ? ' gf-arrive' : ''}"><a href="#client-dashboard">← All folders</a> <b>${esc(folder === 'ALL' ? 'All clients' : CLIENT_TYPES[folder] || folder)}</b></p><div class="filters">
      ${searchBox('Search name, city or eLORA ID  ( / )', state.q)}
      <input type="hidden" data-f="type" value="${esc(state.type)}">
      ${listTools(can.exportClients(), { importHref: add ? '#client-dashboard/import' : '' })}
    </div><div data-list></div>`;

  const drawList = (list, r) => {
    // The office's own columns that a client on this page has something in.
    const own = [...new Set(r.items.flatMap((c) => Object.keys(c.extra)))];
    const srf = r.items.some((c) => c.srfNo);
    if (!r.items.length) {
      const filtered = state.q || state.type;
      list.innerHTML = empty(filtered ? 'No client matches these filters' : 'No clients yet',
        !filtered && add ? '<a class="btn pri" href="#client-dashboard/new">Add the first client</a>' : '');
      return;
    }
    list.innerHTML = `<div class="wide-list cd-list">${table([PICK_ALL, 'Client name', 'Address', 'Licensee', 'Registered mobile no.', 'Registered email ID', 'Ins. eLORA ID', ...(srf ? ['SRF no.'] : []), ...own.map(esc),
      'Units', 'Valid upto', 'Overdue', ...(edit ? ['Actions'] : [])], r.items.map((c, i) => `<tr data-client-id="${c.id}"${c.active ? '' : ' class="cd-off"'}>
      ${pickCell(i, c.name)}
      <td><a class="cd-client" href="#client-dashboard/${c.id}">
        <span><b>${esc(c.name)}</b><small>${esc(CLIENT_TYPES[c.type])}${c.active ? '' : ' · inactive'}</small></span></a></td>
      <td>${placeCell(c)}</td>
      <td>${esc(c.rsoName || '–')}</td>
      <td class="nw">${telLink(c.phone)}${contactLine(c)}</td>
      <td class="cd-mail"${c.email || c.contactEmail ? ` title="${esc(joined([c.email, otherMail(c)]))}"` : ''}>${mailLink(c.email)}${otherMail(c) ? `<small>${mailLink(otherMail(c))}</small>` : ''}</td>
      <td class="nw">${c.eloraInstituteId ? `<span class="cd-code">${esc(c.eloraInstituteId)}</span><button type="button" class="cd-copy" data-copy="${esc(c.eloraInstituteId)}" aria-label="Copy eLORA ID ${esc(c.eloraInstituteId)}" title="Copy">${icon('copy')}</button>` : '–'}</td>
      ${srf ? `<td class="nw">${esc(c.srfNo || '–')}</td>` : ''}${own.map((label) => `<td>${esc(c.extra[label] || '–')}</td>`).join('')}<td class="num"><span class="cd-units">${c.machines}</span></td>
      <td class="nw center">${validUpto(c)}</td>
      <td class="nw">${overdue(c)}</td>${edit ? `<td class="act-cell">${rowActions(c.name, i, [
        ...(change ? [{ icon: 'edit', label: 'Edit', href: `#client-dashboard/${c.id}/edit` }] : []),
        { icon: 'login', label: 'Username and password', href: `#credential-manager?client=${c.id}` },
        ...(remove ? [{ icon: 'delete', label: 'Delete' }] : [])])}</td>` : ''}</tr>`))}</div>` +
      pager(r, 'client');
    if (arrive) { $('.wide-list', list).classList.add('gf-arrive'); arrive = false; }
    resizableColumns(list, 'clients');
    if (edit) wireRowActions(list, (i) => deleteClient(r.items[i], refresh));
    onClick(list, '[data-copy]', async (b) => {
      if (!await copyText(b.dataset.copy, 'eLORA ID copied')) return;
      // The copy icon turns into a tick and the ID flashes green, then both settle back.
      const code = b.previousElementSibling;
      b.innerHTML = icon('check');
      b.classList.add('copied');
      code.classList.remove('flash');
      void code.offsetWidth;
      code.classList.add('flash');
      clearTimeout(b.copiedTimer);
      b.copiedTimer = setTimeout(() => { b.innerHTML = icon('copy'); b.classList.remove('copied'); }, 1400);
    });
    // A click anywhere on a row opens the client, unless it was on a link, a button or a field in it.
    $$('tbody tr[data-client-id]', list).forEach((tr) => tr.addEventListener('click', (e) => {
      if (!e.target.closest('a, button, input, select, .row-act, .pick') && !getSelection().toString()) location.hash = `#client-dashboard/${tr.dataset.clientId}`;
    }));
    picks.wire(list, r.items);
  };
  const picks = exportPicks($('.filters', box));
  const refresh = filterList(box, {
    state,
    path: 'client-dashboard',
    url: '/api/clients',
    address: () => ({ folder: state.type || 'ALL', q: state.q, active: '', page: state.page > 1 ? state.page : '' }),
    changed: () => picks.clear(),
    draw: drawList
  });
  wireListTools($('.filters', box), {
    exportAs: async () => {
      // Ticked rows: the same columns as the server's export, from the rows on screen.
      if (picks.rows.length) return download('becq-clients', [...CLIENT_CSV, ...[...new Set(picks.rows.flatMap((c) => Object.keys(c.extra)))].map((label) => [label, (c) => c.extra[label]])], picks.rows);
      // The server writes the client CSV, with its own guard against formulas.
      const link = document.createElement('a');
      link.href = '/api/clients/export.csv' + query({ ...state, page: '' });
      link.download = '';
      link.click();
    },
    // Upload from Excel floats over this list, not on a page of its own; inside a folder, into that folder.
    importWith: (from) => openImport(from, refresh, state.type)
  });
}

/** The address, with city and state under it; whichever of the two the client has. */
const placeCell = (c) => {
  const place = joined([c.city, c.state], ', ');
  return c.address ? `<span class="cd-addr" title="${esc(c.address)}">${esc(c.address)}</span>${place ? `<small>${esc(place)}</small>` : ''}` : esc(place || '–');
};
/** The contact person's email, else the registered one. */
/** Under the registered mobile no. and email ID: the contact person, with their own number and mail when they differ. */
const otherMail = (c) => (c.contactEmail && c.contactEmail !== c.email ? c.contactEmail : '');
const contactLine = (c) => {
  const phone = c.contactPhone && c.contactPhone !== c.phone ? telLink(c.contactPhone) : '';
  return c.contactName || phone ? `<small>${[c.contactName && esc(c.contactName), phone].filter(Boolean).join(' · ')}</small>` : '';
};

/** The earliest date a machine's QA runs out: the hospital is covered until then. */
const validUpto = (c) => (c.machines && c.earliestDue ? fmtDate(c.earliestDue) : '–');
/** Which machines need QA, each with how it stands; the most urgent three, the rest counted. */
const DUE_SHOWN = 3;
const overdue = (c) => {
  if (!c.machines) return '–';
  if (!c.dueMachines.length) return badge('Valid', 'green');
  const rows = c.dueMachines.slice(0, DUE_SHOWN).map((m) => {
    const days = m.nextDueDate ? daysBetween(today(), m.nextDueDate) : null;
    const [text, tone] = m.failed ? ['QA failed', 'red'] : days === null ? ['No QA', 'grey'] : days < 0 ? [`Overdue ${plural(-days, 'day')}`, 'red']
      : [days === 0 ? 'Due today' : `Due in ${plural(days, 'day')}`, 'amber'];
    return `<div class="cd-due-row" title="${esc(joined([m.make, m.model], ' '))}"><span><b>${esc(MODALITIES[m.modality] || m.modality)}</b><small>${esc(m.serialNo)}</small></span>${badge(text, tone)}</div>`;
  }).join('');
  const more = c.dueMachines.length - DUE_SHOWN;
  return rows + (more > 0 ? `<a class="cd-more" href="#client-dashboard/${c.id}">+${more} more</a>` : '');
};

/** Copies a value and says so. True when it was copied. */
async function copyText(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
    return true;
  } catch {
    toast('Could not copy here; select the text instead');
    return false;
  }
}

/** Delete with the client's name typed. A client with machines or requests is refused (mark it inactive instead). */
const deleteClient = (c, refresh) => confirmDelete({
  title: `Delete ${c.name}`, what: 'client', word: c.name, url: `/api/clients/${c.id}/delete`, done: refresh,
  note: c.machines > 0 ? `${c.name} has ${plural(c.machines, 'machine')}. A client with machines or requests can't be deleted; mark it inactive instead.`
    : 'This deletes the client, its contacts and its timeline notes. It can\'t be undone. A client with requests can\'t be deleted.'
});

/* ---------- Import from Excel ---------- */

const CLIENT_SAMPLE = 'Hospital name\tType\tAddress\tCity\tDistrict\tState\tPincode\tGSTIN\tLicensee\tIns. eLORA No.\tContact person\tCon. per. Mobile No.\tCon. per. Mail ID\n' +
  'Sample Ortho Clinic\tHospital\t5, Main Road\tSalem\tSalem\tTamil Nadu\t636007\t\tDr. A. Kumar\tTN-99001\tRavi S\t9876500001\travi@sample.example\n' +
  'Sample Scan Centre\tScan centre\t\tErode\tErode\tTamil Nadu\t6380\t\t\t\tPriya\t9876500002\t';


/**
 * Clients from Excel, any layout: the columns are matched to our fields, Check runs every row through the client form's
 * own rules without saving, and clients that are already registered can be skipped or updated.
 */
const IMPORT = {
  kind: 'clients', title: 'Import clients', back: '#client-dashboard', noun: 'client', endpoint: '/api/clients/import',
  fields: CLIENT_IMPORT_FIELDS, ownColumns: true, sample: CLIENT_SAMPLE, done: { href: '#client-dashboard', label: 'Open the Client Dashboard' },
  hint: 'Upload any client list from Excel. Its columns can have any names and be in any order; you match them in the next step.',
  columns: [['Client', (r) => esc(r.name || '–')], ['SRF no.', (r) => esc(r.srf || '–')], ['City', (r) => esc(r.city || '–')], ['State', (r) => esc(r.state || '–')],
    // A registered client shows the folder it is in; it stays there unless "Update and move" is chosen.
    ['Folder', (r) => esc((r.duplicate ? r.currentFolder : r.folder) || '–')]],
  folders: { create: (name) => post('/api/clients/folders', { name }) }
};

/**
 * Our fields and the columns the office added before, which then match on their own. One added before we had a field of
 * that name (an "SRF No" column) gives way to the field.
 */
const importFields = async () => [...CLIENT_IMPORT_FIELDS, ...(await get('/api/clients/columns')).map(ownField)
  .filter((own) => !CLIENT_IMPORT_FIELDS.some((f) => score(own.label, f) === 100))];

/** The import as a page of its own: only for an old link to #client-dashboard/import. */
function importPage(box) {
  if (!allowed(box, can.editClients('CREATE'), 'import clients')) return;
  return load(box, async () => importWizard(box, { ...IMPORT, fields: await importFields() }));
}

/**
 * The import floats over the list (from the button that opened it); Close puts it away, Done with the new clients drawn.
 * Opened inside a folder, its new clients go into that folder; from All clients, each row's Type column decides.
 */
async function openImport(from, refresh, code) {
  // The folders as they are now: an office folder's name, and whether Hospital (where a blank Type goes) is still there.
  await loadFolders();
  let fields;
  try { fields = await importFields(); } catch (error) { toast(error.message, 'bad'); return; }
  const blank = CLIENT_TYPES.HOSPITAL || Object.values(CLIENT_TYPES).find((n) => n.trim().toLowerCase() === 'hospital') || '';
  importOverlay({
    ...IMPORT, fields,
    title: code ? `Import clients into ${CLIENT_TYPES[code] || code}` : IMPORT.title,
    folders: { ...IMPORT.folders, into: code ? { code, name: CLIENT_TYPES[code] || code } : null, blank }
  }, { from, onDone: refresh });
}

/* ---------- Form ---------- */

const PROFILE = [['phone', 'registered mobile no.'], ['email', 'registered email ID'], ['address', 'address'], ['pin', 'PIN'], ['gstin', 'GSTIN'], ['eloraInstituteId', 'eLORA ID'],
  ['rsoName', 'licensee'], ['rsoApprovalNo', 'RSO approval no.']];

/** How complete a client's details are, and what is missing. */
function profile(c, hasPrimary) {
  const wanted = PROFILE.map(([k, l]) => [!!c[k], l]);
  wanted.push([hasPrimary, 'primary contact']);
  if (c.nabhStatus === 'ACCREDITED') wanted.push([!!c.nabhNo, 'NABH no.'], [!!c.nabhValidUntil, 'NABH valid until']);
  const missing = wanted.filter(([ok]) => !ok).map(([, l]) => l);
  return { percent: Math.round(100 * (wanted.length - missing.length) / wanted.length), missing };
}

/** @param columns the office's own columns, added while importing a sheet */
function formPage(box, client, folder, columns) {
  if (!allowed(box, can.editClients(client ? 'UPDATE' : 'CREATE'), 'change clients')) return;
  const c = client || { type: folder || Object.keys(CLIENT_TYPES)[0] || '', state: 'Tamil Nadu', nabhStatus: 'NOT_ACCREDITED', contacts: [], extra: {} };
  const back = client ? `#client-dashboard/${client.id}` : '#client-dashboard';
  const stateOptions = '<option value="">Choose a state</option>' + Object.values(STATES).sort().map((s) => `<option${s === c.state ? ' selected' : ''}>${esc(s)}</option>`).join('');
  box.innerHTML = studioForm(`
    <div class="meter"><progress max="100" value="0"></progress><span data-meter></span></div>
    <fieldset><legend>Basic</legend>
      ${field('name', 'Name', input('name', c.name, 'maxlength="150" autocomplete="off" data-chars="name"'), { two: true, required: true })}
      ${field('type', 'Type', select('type', options(CLIENT_TYPES, c.type)), { required: true })}
      <div class="similar wide" data-similar></div>
      ${field('phone', 'Registered mobile no.', input('phone', c.phone, 'maxlength="20" inputmode="tel"'))}
      ${field('email', 'Registered email ID', input('email', c.email, 'type="email" maxlength="150"'))}
      ${field('gstin', 'GSTIN', input('gstin', c.gstin, 'maxlength="15" class="upper" autocomplete="off" spellcheck="false"'), { hint: 'The first two digits choose the state' })}
      ${field('rsoName', 'Licensee', input('rsoName', c.rsoName, 'maxlength="120"'))}
      <div class="f"><label for="f-main-name">Contact person</label><input id="f-main-name" data-main="name" data-rule="person" maxlength="120"></div>
      <div class="f"><label for="f-main-phone">Contact mobile</label><input id="f-main-phone" data-main="phone" maxlength="20" inputmode="tel"></div>
      <div class="f"><label for="f-main-email">Contact email</label><input id="f-main-email" data-main="email" data-rule="email" type="email" maxlength="150"></div>
      ${field('address', 'Address', textarea('address', c.address, 'rows="1" maxlength="500" data-chars="address"'), { two: true })}
      ${field('pin', 'PIN', input('pin', c.pin, 'maxlength="6" inputmode="numeric"'), { hint: 'Fills city, district and state' })}
      ${field('city', 'City', input('city', c.city, 'maxlength="80" data-chars="name"'))}
      ${field('district', 'District', input('district', c.district, 'maxlength="80" data-chars="name"'))}
      ${field('state', 'State', select('state', stateOptions))}
    </fieldset>
    <fieldset><legend>Regulatory</legend>
      ${field('eloraInstituteId', 'eLORA institute ID', input('eloraInstituteId', c.eloraInstituteId, 'maxlength="40"'))}
      ${field('rsoApprovalNo', 'RSO approval no.', input('rsoApprovalNo', c.rsoApprovalNo, 'maxlength="60"'))}
      ${field('nabhStatus', 'NABH status', select('nabhStatus', options(NABH, c.nabhStatus)))}
      ${field('nabhNo', 'NABH number', input('nabhNo', c.nabhNo, 'maxlength="60"'))}
      ${field('nabhValidUntil', 'NABH valid until', input('nabhValidUntil', c.nabhValidUntil, 'type="date"'))}
      ${field('nabhNextAssessment', 'Next NABH assessment', input('nabhNextAssessment', c.nabhNextAssessment, 'type="date"'))}
    </fieldset>
    ${columns.length ? `<fieldset data-field="extra"><legend>Other details</legend>
      ${columns.map((label, i) => `<div class="f"><label for="f-extra-${i}">${esc(label)}</label><input id="f-extra-${i}" data-extra="${esc(label)}" maxlength="500" value="${esc(c.extra[label])}"></div>`).join('')}
      <div class="err wide" role="alert"></div></fieldset>` : ''}
    <fieldset data-field="contacts"><legend>Contacts</legend><div class="wide" data-contacts></div>
      <div class="wide"><button type="button" class="btn sm" data-add-contact>+ Add contact</button></div><div class="err wide" role="alert"></div></fieldset>`, client ? 'Save changes' : 'Save client', back);

  const form = $('form', box);
  const contactsBox = $('[data-contacts]', form);
  const addContact = (k = {}) => {
    const row = document.createElement('div');
    row.className = 'contact-row';
    if (k.id) row.dataset.id = k.id;
    row.innerHTML = `<input data-k="name" data-rule="person" placeholder="Name *" aria-label="Contact name" maxlength="120" value="${esc(k.name)}">
      <input data-k="designation" placeholder="Designation" aria-label="Designation" maxlength="80" value="${esc(k.designation)}">
      <input data-k="phone" placeholder="Phone" aria-label="Contact phone" maxlength="20" inputmode="tel" value="${esc(k.phone)}">
      <input data-k="email" placeholder="Email" aria-label="Contact email" type="email" maxlength="150" value="${esc(k.email)}">
      <label class="check"><input type="radio" name="primary" ${k.isPrimary ? 'checked' : ''}> Primary</label>
      <button type="button" class="btn ghost sm" aria-label="Remove contact">${icon('close')}</button>`;
    $('button', row).addEventListener('click', () => { row.remove(); changed(); });
    contactsBox.append(row);
  };
  // Values set from script do not fire events; the meter and the preview listen for this one.
  const changed = () => form.dispatchEvent(new Event('change'));
  // Basic's contact boxes are the primary contact (else the first one): the same person as that row under Contacts.
  const mainRow = () => $$('.contact-row', contactsBox).find((row) => $('[name=primary]', row).checked) || $('.contact-row', contactsBox);
  const showMain = () => $$('[data-main]', form).forEach((i) => {
    const row = mainRow();
    const value = row ? $(`[data-k="${i.dataset.main}"]`, row).value : '';
    if (i.value !== value) i.value = value;
  });
  const contacts = () => $$('.contact-row', contactsBox).map((row) => ({
    ...Object.fromEntries($$('[data-k]', row).map((i) => [i.dataset.k, i.value.trim() || null])),
    isPrimary: $('[name=primary]', row).checked,
    id: Number(row.dataset.id) || null
  })).filter((k) => k.name || k.designation || k.phone || k.email);
  const meter = () => {
    const p = profile(formValues(form), contacts().some((k) => k.name));
    $('.meter progress', form).value = p.percent;
    $('[data-meter]', form).textContent = `Profile ${p.percent}% complete` + (p.missing.length ? ` · missing: ${p.missing.join(', ')}` : '');
  };

  (c.contacts.length ? c.contacts : [{}]).forEach(addContact);
  $('[data-add-contact]', form).addEventListener('click', () => { addContact(); meter(); });
  showMain();
  $$('[data-main]', form).forEach((i) => i.addEventListener('input', () => {
    if (!mainRow()) addContact();
    $(`[data-k="${i.dataset.main}"]`, mainRow()).value = i.value;
  }));
  contactsBox.addEventListener('input', showMain);
  form.addEventListener('change', showMain);
  form.addEventListener('input', meter);
  form.addEventListener('change', meter);
  meter();

  const nabhFields = ['nabhNo', 'nabhValidUntil', 'nabhNextAssessment'].map((name) => $(`[data-field="${name}"]`, form));
  const nabh = () => nabhFields.forEach((f) => { f.hidden = form.elements.nabhStatus.value === 'NOT_ACCREDITED'; });
  form.elements.nabhStatus.addEventListener('change', nabh);
  nabh();

  form.elements.gstin.addEventListener('input', () => {
    const state = STATES[form.elements.gstin.value.trim().slice(0, 2)];
    if (state) form.elements.state.value = state;
    changed();
  });

  form.elements.pin.addEventListener('input', async () => {
    const pin = form.elements.pin.value.trim();
    if (!/^[1-9][0-9]{5}$/.test(pin)) return;
    let found;
    try { found = (await get(`/api/pincodes/${pin}`)).items; } catch (_) { return; /* only a convenience */ }
    if (!found.length || form.elements.pin.value.trim() !== pin) return;
    const { district, state } = found[0];
    if (!form.elements.city.value.trim()) form.elements.city.value = district;
    form.elements.district.value = district;
    const known = Object.values(STATES).find((s) => s.toLowerCase() === state.toLowerCase());
    if (known) form.elements.state.value = known;
    changed();
  });

  const similar = $('[data-similar]', form);
  form.elements.name.addEventListener('input', debounce(async () => {
    const name = form.elements.name.value.trim();
    let found = [];
    if (name.length >= 3) {
      try { found = (await get('/api/clients/similar' + query({ name }))).items; } catch (_) { /* only a hint */ }
    }
    if (form.elements.name.value.trim() !== name) return;
    found = found.filter((s) => !client || s.id !== client.id);
    similar.innerHTML = found.length ? 'Did you mean ' + found.map((s) => `<a href="#client-dashboard/${s.id}" target="_blank" rel="noopener">${esc(s.name)}${s.city ? ` (${esc(s.city)})` : ''}</a>`).join(', ') + '?' : '';
  }, 300));

  onSave(form, {
    path: 'client-dashboard',
    save: (values) => {
      const extra = Object.fromEntries($$('[data-extra]', form).map((i) => [i.dataset.extra, i.value.trim()]));
      const body = { ...values, contacts: contacts(), extra };
      return client ? put(`/api/clients/${client.id}`, body) : post('/api/clients', body);
    },
    done: () => client ? 'Changes saved' : `${form.elements.name.value.trim()} added`
  });
  const v = form.elements;
  studio(box, {
    eyebrow: 'Client Dashboard',
    title: client ? `Edit ${client.name}` : 'New client',
    back,
    side: $('.meter', form),
    preview: () => {
      const name = v.name.value.trim();
      const primary = contacts().find((k) => k.isPrimary) || contacts()[0];
      const p = profile(formValues(form), contacts().some((k) => k.name));
      return `<div class="pv-head"><span class="pv-mark">${esc(initials(name))}</span>${ring(p.percent, `Profile ${p.percent}% complete`)}</div>
        <b class="pv-name">${esc(name || 'Client name')}</b><span class="pv-sub">${esc(CLIENT_TYPES[v.type.value])}${v.city.value.trim() ? ' · ' + esc(v.city.value.trim()) : ''}</span>
        ${previewLines([['State', v.state.value], ['Registered mobile', v.phone.value.trim()], ['Registered email', v.email.value.trim()], ['GSTIN', v.gstin.value.trim().toUpperCase()], ['Licensee', v.rsoName.value.trim()], ['eLORA ID', v.eloraInstituteId.value.trim()], ['Primary contact', primary && primary.name], ['NABH', NABH[v.nabhStatus.value]]])}`;
    }
  });
  form.elements.name.focus();
}

/* ---------- Client 360 ---------- */

async function clientPage(box, id) {
  const c = await get(`/api/clients/${encodeURIComponent(id)}`);
  const bundles = c.active ? (await get('/api/equipment/bundles' + query({ clientId: c.id, days: 30 }))).items : [];
  const primary = primaryContact(c);
  const p = profile(c, !!primary);
  const k = c.cards;
  const health = healthOf(k);
  // A new request starts with the Service Request form (SRF) for this hospital; once its signed copy is verified,
  // the SRF page offers the ULR form. View machines opens this hospital's machines in the Equipment Register.
  const actions = [
    `<a class="btn" href="#equipment-register/hospital/${c.id}">View machines</a>`,
    can.newSrf() && c.active ? `<a class="btn" href="#srf/new?client=${c.id}">+ New request</a>` : '',
    can.editEquipment('CREATE') && c.active ? `<a class="btn" href="#equipment-register/new?client=${c.id}">+ Add machine</a>` : '',
    k.equipment ? '<button type="button" class="btn" data-stickers>Print QR stickers</button>' : '',
    can.editClients() ? `<a class="btn" href="#client-dashboard/${c.id}/edit">Edit</a>` : '',
    can.editClients() ? `<button type="button" class="btn" data-active>${c.active ? 'Make inactive' : 'Make active again'}</button>` : ''
  ].join('');
  const edited = c.lastEdited ? ` · Last edited by ${esc(c.lastEdited.by || 'a former user')} · ${esc(ago(c.lastEdited.at))}` : '';

  box.innerHTML = pageHead(`${esc(c.name)} ${badge(HEALTH[health], HEALTH_TONE[health])}${c.active ? '' : ' ' + badge('Inactive')}`, actions,
    `${c.srfNo ? `SRF ${esc(c.srfNo)} · ` : ''}${esc(joined([CLIENT_TYPES[c.type], joined([c.city, c.state], ', ')], ' · '))}${edited}`) +
    (c.active ? '' : `<div class="note">Inactive: ${esc(c.inactiveReason)}</div>`) + nabhNote(c) +
    (bundles.length ? `<div class="note blue"><b>${icon('spark')}One visit can cover ${plural(bundles[0].machines.length, 'machine')}</b>${bundleCards(bundles)}</div>` : '') +
    `<div class="strip cards">
      <div class="stat ${k.failed || k.overdue ? 'red' : k.dueSoon ? 'amber' : ''}"><b data-count="${k.equipment}">${k.equipment}</b><span>${countsOf(k, 'Equipment')}</span></div>
      <div class="stat"><b data-count="${k.openRequests}">${k.openRequests}</b><span>Open requests</span></div>
      <div class="stat" title="${esc(p.missing.length ? 'Missing: ' + p.missing.join(', ') : 'Nothing missing')}"><b data-count="${p.percent}">${p.percent}<i class="unit">%</i></b><span>Profile complete</span></div>
      <div class="stat soon"><b>–</b><span>Reports issued · coming soon</span></div>
      ${'outstanding' in c ? `<div class="stat ${c.outstanding === null ? 'soon' : ''}"><b>${c.outstanding === null ? '–' : '₹' + esc(Number(c.outstanding).toLocaleString('en-IN'))}</b><span>Outstanding${c.outstanding === null ? ' · coming soon' : ''}</span></div>` : ''}
    </div>` +
    '<div>' + facts([['Primary contact', primary && joined([primary.name, primary.designation, primary.phone])], ['Registered mobile no.', c.phone], ['Registered email ID', c.email],
      ['GSTIN', c.gstin], ['eLORA ID', c.eloraInstituteId], ['RSO', rsoOf(c)], ['NABH', nabhOf(c)], ['Address', addressOf(c)], ...Object.entries(c.extra)]) +
      '<div data-line></div></div>';

  onClick(box, '[data-stickers]', (b) => machineStickers(b, c));
  onClick(box, '[data-active]', () => setActive(c, () => load(box, () => clientPage(box, id))));
  hospitalTimeline($('[data-line]', box), c);
}

/** An inactive client keeps all its history but takes no new requests or machines. */
function setActive(c, done) {
  modal({
    title: c.active ? `Make ${c.name} inactive` : `Make ${c.name} active again`, submit: c.active ? 'Make inactive' : 'Make active', danger: c.active,
    body: c.active
      ? '<p class="sub">Its history is kept. No new requests or machines can be added until it is active again.</p>' +
        field('reason', 'Reason', textarea('reason', '', 'rows="3" maxlength="300"'), { required: true })
      : '<p class="sub">New requests and machines can be added for it again.</p>',
    onSubmit: async (v) => {
      await post(`/api/clients/${c.id}/${c.active ? 'deactivate' : 'reactivate'}`, c.active ? { reason: v.reason } : {});
      toast(c.active ? `${c.name} is now inactive` : `${c.name} is active again`);
      done();
    }
  });
}

/** QR stickers for every machine of the hospital that is still in use, on one sheet. */
async function machineStickers(button, c) {
  button.disabled = true;
  try {
    // Every page of the list, so a hospital with many machines gets all of its stickers.
    const machines = (await fetchAll('/api/equipment', { clientId: c.id })).filter((m) => m.status !== 'DECOMMISSIONED');
    if (machines.length) printStickers(machines);
    else toast('No machines in use to print stickers for', 'bad');
  } catch (error) {
    toast(error.message, 'bad');
  } finally {
    button.disabled = false;
  }
}

function nabhNote(c) {
  if (!c.nabhNextAssessment || c.nabhStatus === 'NOT_ACCREDITED') return '';
  const days = daysBetween(today(), c.nabhNextAssessment);
  if (days < 0) return '';
  const due = c.nabhMachinesDue;
  return `<div class="note ${due ? 'amber' : 'green'}">${icon('shield')}NABH assessment ${days === 0 ? 'today' : 'in ' + plural(days, 'day')} (${fmtDate(c.nabhNextAssessment)}) · ${due ? `${plural(due, 'machine')} ${due === 1 ? 'needs' : 'need'} QA before that` : 'all machines stay valid until then'}</div>`;
}
