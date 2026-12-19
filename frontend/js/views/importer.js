/*
 * The Excel import that Clients, Equipment and ULR share: upload a sheet, check its rows, import them.
 * Any sheet works: each of its columns is matched to one of our fields (guessed, remembered from last time, or chosen).
 * When every needed field is matched the import goes straight on to Check, with the matches one click away; the
 * matching table only shows when a needed column is missing or the user asks for it. Check runs every row through the
 * server's own rules without saving, and rows that are already registered can be skipped, used to update the record, or (clients) used to fill only what it has empty.
 */
import { $, $$, badge, busy, esc, field, icon, input, modal, pageHead, plural, post, refuse, table, toast } from '../core.js';
import { parseGrid } from '../cells.js';
import { bestSheet, bodyRows, guess, headingRow, missingFields, newColumns, norm, ownField, related, toRecord } from '../import-match.js';
import { readXlsx } from '../xlsx.js';

const letter = (i) => (i >= 26 ? letter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

/* Only the columns someone matched by hand are remembered: a guess is made again (and better) next time. */
const mapKey = (kind) => `becq.importMap2.${kind}`;

function remembered(kind) {
  try { return JSON.parse(localStorage.getItem(mapKey(kind))) || {}; } catch { return {}; }
}

function remember(kind, headers, mapping, how) {
  const saved = remembered(kind);
  headers.forEach((h, i) => {
    if (!norm(h)) return;
    if (how[i] === 'auto') delete saved[norm(h)];
    else saved[norm(h)] = mapping[i] || '';
  });
  try { localStorage.setItem(mapKey(kind), JSON.stringify(saved)); } catch { /* private mode: fine */ }
}

/** Reads a chosen or dropped file into sheets of cells. */
async function readFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) {
    const sheets = await readXlsx(await file.arrayBuffer());
    if (!sheets.length) throw new Error('The workbook has no sheets');
    return sheets;
  }
  if (name.endsWith('.xls')) throw new Error('This is the old Excel format (.xls). Open it in Excel and save it as .xlsx');
  if (!/\.(csv|tsv|txt)$/.test(name)) throw new Error('Only Excel (.xlsx, .xlsm) and .csv files can be imported');
  return [{ name: file.name, rows: parseGrid(await file.text()) }];
}

/**
 * The import as a sheet that floats over the list instead of pushing it down: it grows out of the button that opened
 * it, the list stays where it is under a frosted scrim, and Close, Esc or a click on the scrim folds it back into the
 * button. `onDone` runs after Done (the list is drawn again with the new rows).
 */
export function importOverlay(config, { from = null, onDone = () => {} } = {}) {
  const host = document.getElementById('view') || document.body;
  $('.imp-layer', host)?.remove();
  const layer = document.createElement('div');
  layer.className = 'imp-layer';
  layer.innerHTML = `<div class="imp-scrim" aria-hidden="true"></div>
    <section class="imp-float" role="dialog" aria-modal="true" aria-label="${esc(config.title)}"><div class="imp-float-in"></div></section>`;
  host.append(layer);
  const sheet = $('.imp-float', layer);
  // Over the page's own column (not the side bar), and growing from the button that opened it.
  const place = () => {
    const r = host.getBoundingClientRect();
    layer.style.setProperty('--hl', `${Math.max(0, r.left)}px`);
    layer.style.setProperty('--hw', `${Math.min(r.width, innerWidth)}px`);
  };
  place();
  if (from) {
    const b = from.getBoundingClientRect();
    const s = sheet.getBoundingClientRect();
    sheet.style.setProperty('--ox', `${b.left + b.width / 2 - s.left}px`);
    sheet.style.setProperty('--oy', `${b.top + b.height / 2 - s.top}px`);
  }
  let closing = false;
  // Once rows were saved, any way of closing draws the list again (also after "Import another file").
  let saved = false;
  const close = (after = saved ? onDone : () => {}) => {
    if (closing) return;
    closing = true;
    removeEventListener('resize', place);
    removeEventListener('keydown', onKey, true);
    layer.classList.add('out');
    const gone = () => { layer.remove(); after(); if (from?.isConnected) from.focus(); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) gone();
    else sheet.addEventListener('animationend', gone, { once: true });
  };
  // Esc closes the sheet, unless a menu or a dialog inside it is open (it closes that first).
  const onKey = (e) => {
    if (e.key !== 'Escape' || !layer.isConnected || $('dialog[open], #modal')) return;
    if (e.target.closest?.('.ss-pop, select')) return;
    e.stopPropagation();
    close();
  };
  addEventListener('resize', place);
  addEventListener('keydown', onKey, true);
  $('.imp-scrim', layer).addEventListener('click', () => close());
  importWizard($('.imp-float-in', layer), {
    ...config, inline: true, done: { label: 'Done' },
    onClose: () => close(),
    onDone: () => close(onDone),
    onSaved: () => { saved = true; }
  });
  requestAnimationFrame(() => $('[data-imp-close]', layer)?.focus({ preventScroll: true }));
  return { close };
}

/**
 * config: { kind, title, back, noun, endpoint, fields: [{ key, label, required, aliases }], columns: [[heading, row → html]],
 *           done: { href, label }, sample, hint,
 *           send?: request → Promise, when every request needs a wrapper (the open vault),
 *           ownColumns?: true when a column none of the fields takes can be added as a new one,
 *           folders?: { into: { code, name } | null, blank: name of the folder a blank Type goes to ('' if none),
 *                       create: name → Promise } }
 * With folders (clients), Check says which folder the new rows go into: the folder the import was opened in, or each
 * row's Type column. A Type that names no folder can be made into one there, and a registered client keeps its folder
 * unless "Update and move" is chosen for it.
 */
export function importWizard(box, config) {
  config = { ...config, fields: [...config.fields] }; // new columns are added to this import's fields
  const required = config.fields.filter((f) => f.required);
  const ask = (body) => (config.send || ((request) => request))(post(config.endpoint, sendWith(body)));
  // Passwords in the file are never put on the page.
  const hidesCells = config.fields.some((f) => f.secret);
  const isSecret = (i) => byKey(state.mapping[i])?.secret || /passw|pwd/.test(norm(state.headers[i]));
  const byKey = (key) => config.fields.find((f) => f.key === key);
  // A small sheet drawn in CSS: a green heading row, rows of cells, and the upload arrow on its corner.
  const art = `<span class="imp-art" aria-hidden="true"><span class="imp-sheet">${'<i></i>'.repeat(12)}</span><span class="imp-badge">${icon('upload')}</span></span>`;
  // Inline (config.inline): a panel on the list itself, with Close, instead of a page of its own.
  const head = config.inline
    ? `<div class="imp-inline-head"><b>${esc(config.title)}</b><button type="button" class="btn sm" data-imp-close>Close</button></div>`
    : pageHead(config.title, `<a class="btn" href="${config.back}">Back</a>`);
  box.innerHTML = head +
    `<div class="imp">
      <div class="imp-start">
        <label class="imp-drop" data-drop>
          <input type="file" accept=".xlsx,.xlsm,.csv,.tsv,.txt" hidden data-file>
          ${art}
          <span class="imp-drop-ic">${icon('upload')}</span>
          <b>Drop your Excel sheet here</b>
          <span class="imp-drop-sub">any column names, in any order · title rows are skipped</span>
          <span class="btn pri imp-pick">${icon('upload')}Choose a file</span>
          <span class="imp-formats"><em>.xlsx</em><em>.xlsm</em><em>.csv</em></span>
        </label>
      </div>
      <div class="imp-links">
        <button type="button" class="imp-link" data-paste-open aria-expanded="false">${icon('copy')}Paste cells instead</button>
        <button type="button" class="imp-link" data-sample>${icon('file')}Try sample rows</button>
      </div>
      <div class="imp-paste" data-paste-box hidden>
        <textarea class="paste" data-text rows="6" aria-label="Cells to import" spellcheck="false" placeholder="Paste the heading row and the rows under it"></textarea>
        <div class="actions"><button class="btn pri" data-paste>Use pasted cells</button></div>
      </div>
      <div data-source></div>
      <div data-map></div>
      <div data-result></div>
    </div>`;

  const source = $('[data-source]', box);
  const mapBox = $('[data-map]', box);
  const result = $('[data-result]', box);
  const drop = $('[data-drop]', box);
  let state = null; // { file, sheets, sheet, at, headers, rows, mapping, how, fresh, picks, edits, manual }; fresh: the new columns,
                    // picks: row → id of the client chosen when several share its name;
                    // edits: row → the values typed here for a row that could not be added as it was
  let runs = 0;     // counts checks, so only the latest one is drawn
  const folders = config.folders || null;
  // Inside a folder its new clients go there; the sheet's Type column decides only when the user says so.
  let sheetType = false;
  const sendWith = (body) => (folders ? { ...body, folder: folders.into?.code || null, sheetType: !folders.into || sheetType } : body);

  async function open(file) {
    try {
      const sheets = await readFile(file);
      start({ file: file.name, sheets, sheet: bestSheet(sheets, config.fields) });
    } catch (error) {
      source.innerHTML = `<div class="note amber">${icon('alert')}${esc(error.message || 'This file could not be read')}</div>`;
      mapBox.innerHTML = result.innerHTML = '';
    }
  }

  function start(next) {
    state = { ...next, at: headingRow(next.sheets[next.sheet].rows, config.fields) };
    $('.imp-start', box).classList.add('loaded');
    $('[data-paste-box]', box).hidden = true;
    $('.imp-links', box).hidden = true;
    drop.classList.add('compact');
    $('b', drop).textContent = 'Drop another file to replace it';
    $('.imp-pick', drop).lastChild.textContent = 'Choose another';
    load();
  }

  /** (Re)reads the headings and rows for the chosen sheet and heading row, then guesses the matches. */
  function load() {
    const grid = state.sheets[state.sheet].rows;
    const width = Math.max(0, ...grid.slice(state.at, state.at + 50).map((r) => r.length));
    state.headers = Array.from({ length: width }, (_, i) => String(grid[state.at]?.[i] ?? '').trim());
    state.rows = bodyRows(grid, state.at);
    const guessed = guess(state.headers.map((h, i) => h || `Column ${letter(i)}`), config.fields, remembered(config.kind));
    state.mapping = guessed.map((g) => g.field);
    state.how = guessed.map((g) => g.how);
    state.picks = new Map();
    state.edits = new Map();
    state.fresh = config.ownColumns ? newColumns(state.headers, state.rows, state.mapping) : [];
    drawSource();
    if (!related(state.headers, state.mapping, state.how, config.fields)) { drawUnrelated(); return; }
    // Every needed field found: no questions, straight on to Check. The matches stay one click away.
    if (!state.manual && state.rows.length && !missingFields(config.fields, state.mapping).length) autoCheck();
    else drawMap();
  }

  /** A file that is some other kind of list: nothing of it is taken. */
  function drawUnrelated() {
    runs++;
    result.innerHTML = '';
    mapBox.innerHTML = `<div class="note amber" role="alert">${icon('alert')}<span><b>This is not a ${esc(config.noun)} list, so it can't be imported.</b>
      It needs a column for ${required.map((f) => `<b>${esc(f.label)}</b>`).join(', ')}. If it is the right file, choose the row its headings are in above, or correct the headings and upload it again.</span></div>`;
  }

  /** The short line that replaces the matching table when every column was matched for the user. */
  async function autoCheck() {
    result.innerHTML = '';
    const pairs = state.headers.map((h, i) => [h || `Column ${letter(i)}`, byKey(state.mapping[i])]).filter(([, f]) => f);
    mapBox.innerHTML = `<div class="imp-auto">
        <span class="imp-auto-ic">${icon('check')}</span>
        <div><b>${plural(pairs.length, 'column')} matched automatically</b>
          <div class="imp-auto-list">${pairs.map(([h, f]) => `<span>${esc(h)} ${icon('arrow')} <b>${esc(f.label)}</b></span>`).join('')}</div></div>
        <button type="button" class="btn sm" data-change>Change matching</button>
      </div>${freshBox()}`;
    wireFresh();
    $('[data-change]', mapBox).addEventListener('click', () => { state.manual = true; drawMap(); });
    const ok = await busy(null, check);
    // The server refused the rows as matched: show the table so the user can fix the matches.
    if (!ok) { state.manual = true; drawMap(); }
  }

  /* ---------- New columns: in the file, but not one of our fields ---------- */

  const isAdded = (i) => (state.mapping[i] || '').startsWith('x:');

  function freshBox() {
    if (!state.fresh.length) return '';
    return `<div class="imp-new" role="group" aria-label="New columns in this file">
        <div class="imp-new-head"><b>${plural(state.fresh.length, 'new column')} in this file</b>
          ${state.fresh.length > 1 ? '<button type="button" class="btn sm" data-new-all="add">Add all</button><button type="button" class="btn sm ghost" data-new-all="">Skip all</button>' : ''}</div>
        ${state.fresh.map((i) => {
          const samples = state.rows.map((r) => String(r.cells[i] ?? '').trim()).filter(Boolean).slice(0, 2).join(', ');
          const radio = (v, label, on) => `<label class="check"><input type="radio" name="imp-new-${i}" data-new="${i}" value="${v}" ${on ? 'checked' : ''}> ${label}</label>`;
          return `<div class="imp-new-row"><span><b>${esc(state.headers[i])}</b><small>${esc(samples.slice(0, 70))}</small></span>
            <span class="imp-new-do" role="radiogroup" aria-label="${esc(state.headers[i])}">${radio('add', 'Add as new column', isAdded(i))}${radio('', 'Skip', !isAdded(i))}</span></div>`;
        }).join('')}
      </div>`;
  }

  /** Puts column `i` into a field; "x:" keys are new columns and become a field of this import. */
  function choose(i, key) {
    if (key.startsWith('x:') && !byKey(key)) config.fields.push(ownField(key.slice(2)));
    state.mapping[i] = key;
    state.how[i] = '';
  }

  function wireFresh() {
    const redo = async () => { if (!await busy(null, check)) { state.manual = true; drawMap(); } };
    const set = (i, add) => choose(i, add ? ownField(state.headers[i]).key : '');
    $$('[data-new]', mapBox).forEach((radio) => radio.addEventListener('change', () => {
      set(Number(radio.dataset.new), radio.value === 'add');
      redo();
    }));
    $$('[data-new-all]', mapBox).forEach((b) => b.addEventListener('click', () => {
      state.fresh.forEach((i) => set(i, b.dataset.newAll === 'add'));
      $$('[data-new]', mapBox).forEach((radio) => { radio.checked = radio.value === b.dataset.newAll; });
      redo();
    }));
  }

  function drawSource() {
    const { sheets } = state;
    const headingChoices = sheets[state.sheet].rows.slice(0, 15).map((r, i) =>
      `<option value="${i}" ${i === state.at ? 'selected' : ''}>Row ${i + 1}${r.some((c) => c) && !(hidesCells && i !== state.at) ? ` · ${esc(r.filter((c) => c).slice(0, 3).join(', ').slice(0, 40))}` : ''}</option>`).join('');
    source.innerHTML = `<div class="imp-file">
        <span class="imp-file-ic">${icon('file')}</span>
        <div><b>${esc(state.file)}</b><small>${plural(state.rows.length, 'row')} found</small></div>
        ${sheets.length > 1 ? `<label>Sheet <select data-sheet>${sheets.map((s, i) => `<option value="${i}" ${i === state.sheet ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>` : ''}
        <label>Headings in <select data-at>${headingChoices}</select></label>
      </div>`;
    const sheetSelect = $('[data-sheet]', source);
    if (sheetSelect) sheetSelect.addEventListener('change', () => start({ ...state, sheet: Number(sheetSelect.value) }));
    $('[data-at]', source).addEventListener('change', (e) => { state.at = Number(e.target.value); load(); });
  }

  function drawMap() {
    runs++; // a check still on its way is no longer wanted
    result.innerHTML = '';
    const addNew = (i) => {
      const own = config.ownColumns && state.fresh.includes(i) && ownField(state.headers[i]);
      return own && !byKey(own.key) ? `<option value="${esc(own.key)}">+ Add as new column</option>` : '';
    };
    const options = (chosen, i) => `<option value="">— Skip this column —</option>${addNew(i)}` + config.fields.map((f) =>
      `<option value="${esc(f.key)}" ${f.key === chosen ? 'selected' : ''}>${esc(f.label)}${f.required ? ' *' : ''}</option>`).join('');
    const uses = new Map();
    state.mapping.forEach((k) => { if (k) uses.set(k, (uses.get(k) || 0) + 1); });
    const chip = (i) => {
      const key = state.mapping[i];
      if (!key) return badge('Skipped', 'grey');
      if (uses.get(key) > 1) return badge('Joined', 'amber', 'link');
      return { saved: badge('Remembered', 'blue', 'check'), auto: badge('Auto-matched', 'green', 'check') }[state.how[i]] || badge('Chosen', 'grey', 'check');
    };
    const rows = state.headers.map((h, i) => {
      const samples = state.rows.map((r) => String(r.cells[i] ?? '').trim()).filter(Boolean).slice(0, 3);
      return `<tr class="${state.mapping[i] ? '' : 'imp-skip'}">
        <td><b>${esc(h || '(no heading)')}</b><small>Column ${letter(i)}</small></td>
        <td class="imp-samples">${samples.length && isSecret(i) ? '<i>hidden</i>' : samples.length ? samples.map((s) => `<span>${esc(s.slice(0, 40))}</span>`).join('') : '<i>empty</i>'}</td>
        <td class="imp-arrow">${icon('arrow')}</td>
        <td><select data-col="${i}" aria-label="Field for ${esc(h || `column ${letter(i)}`)}">${options(state.mapping[i], i)}</select></td>
        <td>${chip(i)}</td></tr>`;
    });
    const matched = new Set(state.mapping.filter(Boolean));
    const missing = missingFields(config.fields, state.mapping);
    const standIn = config.fields.filter((f) => f.fallback && !matched.has(f.key) && matched.has(f.fallback));
    const unused = config.fields.filter((f) => !f.required && !matched.has(f.key));
    const auto = state.how.filter((h, i) => h && state.mapping[i]).length;
    mapBox.innerHTML = `<h3 class="imp-h">Match your columns to ours</h3>
      <p class="sub">${auto ? `${plural(auto, 'column')} matched for you. ` : ''}Check each one and change any that are wrong. Columns you don't need can be skipped. Two columns for one field are joined (Address 1 + Address 2).</p>
      ${table(['Column in your file', 'First values', '', 'Goes into', ''], rows).replace('class="tbl"', 'class="tbl imp-map"')}
      ${standIn.map((f) => `<div class="note">${icon('link')}No ${esc(f.label)} column in this file: each row's <b>${esc(byKey(f.fallback).label)}</b> is used as its ${esc(f.label)}.</div>`).join('')}
      ${missing.length ? `<div class="note amber">${icon('alert')}Choose a column for ${missing.map((f) => `<b>${esc(f.label)}</b>`).join(' and ')}. It is needed.</div>` : ''}
      ${unused.length ? `<p class="sub imp-unused">Not in this file: ${unused.map((f) => esc(f.label)).join(', ')}</p>` : ''}
      <div class="actions"><button class="btn pri" data-check ${missing.length || !state.rows.length ? 'disabled' : ''}>Check ${plural(state.rows.length, 'row')}</button></div>`;
    $$('[data-col]', mapBox).forEach((sel) => sel.addEventListener('change', () => {
      const i = Number(sel.dataset.col);
      choose(i, sel.value);
      drawMap();
    }));
    $('[data-check]', mapBox).addEventListener('click', (e) => busy(e.target, check));
  }

  /** Checks every row. `before` ({ rows, plan }) is the last check, whose choices are kept where the row is as it was. */
  async function check(before) {
    const records = state.rows.map((r, i) => {
      const record = { ...toRecord(r.cells, state.mapping, config.fields), ...state.edits.get(i) };
      return state.picks.has(i) ? { ...record, _client: String(state.picks.get(i)) } : record;
    });
    if (!records.length) refuse(null, `There are no ${config.noun}s under the heading row`);
    remember(config.kind, state.headers, state.mapping, state.how);
    const mine = ++runs;
    const checked = await ask({ rows: records, dryRun: true });
    // Another file, sheet or heading row was chosen meanwhile.
    if (mine !== runs) return null;
    // What to do with each row: add it, fill or update the registered one, or leave it out.
    const kind = (r) => [r.ok, r.duplicate, r.repeatOf, r.canAdd, r.fills?.length, r.updateError].join('|');
    const plan = checked.rows.map((r, i) => (before && kind(before.rows[i]) === kind(r) ? before.plan[i]
      : r.ok ? 'add' : r.duplicate && r.fills?.length ? 'fill' : r.duplicate && !r.updateError ? 'skip' : 'out'));
    drawResult(checked, records, plan);
    if (!before) result.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return checked;
  }

  function drawResult(checked, records, plan) {
    const count = (what) => plan.filter((p) => p === what).length;
    const dupes = checked.rows.filter((r) => r.duplicate).length;
    const canUpdate = checked.rows.filter((r) => r.duplicate && !r.updateError).length;
    const canFill = checked.rows.filter((r) => r.duplicate && r.fills?.length).length;
    const repeats = checked.rows.filter((r) => r.repeatOf).length;
    const addable = checked.rows.filter((r) => r.canAdd).length;
    const problems = checked.rows.filter((r) => !r.ok && !r.duplicate && !r.repeatOf).length;
    // Rows whose client name several clients share. Copies of one client (same city and state) can be settled in one go.
    const unsure = checked.rows.map((r, i) => i).filter((i) => checked.rows[i].clients && !state.picks.has(i));
    const place = (c) => [c.city, c.state].map((v) => norm(v || '')).join('|');
    const copies = unsure.filter((i) => checked.rows[i].clients.every((c) => c.city && place(c) === place(checked.rows[i].clients[0])));
    const what = (r, i) => {
      if (r.clients) {
        return `<select data-client="${i}" class="imp-plan ${state.picks.has(i) ? 'update' : ''}"><option value="">Leave out</option>${r.clients.map((c) =>
          `<option value="${c.id}" ${state.picks.get(i) === c.id ? 'selected' : ''}>${esc(`Add to ${[c.code, c.city, c.phone].filter(Boolean).join(' · ')}`)}</option>`).join('')}</select>${state.picks.has(i) && !r.ok ? own(r, i) : ''}`;
      }
      return own(r, i);
    };
    // A row that can't be saved as it is: Add asks for the values it needs.
    const addOrOut = (i, added) => `<select data-edit="${i}" class="imp-plan ${added ? 'update' : ''}"><option value="">Leave out</option><option value="add" ${added ? 'selected' : ''}>Add</option></select>`;
    const own = (r, i) => {
      if (r.ok && state.edits.has(i)) return addOrOut(i, true);
      if (r.ok) return `<span class="imp-do add">${icon('plus')}Add</span>`;
      if (r.duplicate && (r.fills?.length || !r.updateError)) {
        const opt = (v, label) => `<option value="${v}" ${plan[i] === v ? 'selected' : ''}>${esc(label)}</option>`;
        return `<select data-plan="${i}" class="imp-plan ${['move', 'fill'].includes(plan[i]) ? 'update' : plan[i]}">${opt('skip', 'Skip')}${
          r.fills?.length ? opt('fill', `Fill ${plural(r.fills.length, 'empty detail')}`) : ''}${
          r.updateError ? '' : opt('update', r.currentFolder ? `Update, stay in ${r.currentFolder}` : 'Update it')}${
          folders && r.folder && !r.updateError ? opt('move', `Update and move to ${r.folder}`) : ''}</select>`;
      }
      // The same client twice in the file: the user says whether it is one to add as well.
      if (r.repeatOf) {
        return `<select data-plan="${i}" class="imp-plan ${plan[i] === 'again' ? 'update' : ''}"><option value="out">Leave out</option><option value="again" ${plan[i] === 'again' ? 'selected' : ''}>Add</option></select>`;
      }
      // One wrong value (an email): the user says whether the row is added without it.
      if (r.canAdd) {
        return `<select data-plan="${i}" class="imp-plan ${plan[i] === 'loose' ? 'update' : ''}"><option value="out">Leave out</option><option value="loose" ${plan[i] === 'loose' ? 'selected' : ''}>Add</option></select>`;
      }
      if (r.duplicate) return `<span class="imp-do">Left out</span>`; // nothing is wrong with it: it is in the system
      return addOrOut(i, false);
    };
    const status = (r) => {
      const notes = (r.notes || []).map((n) => `<small class="imp-why">${esc(n)}</small>`).join('');
      if (r.ok) return badge('New', 'green', 'check') + notes;
      if (r.duplicate) {
        return `${badge('Already registered', 'blue', 'copy')}<small class="imp-dupe">${esc(r.existing || '')}</small>` +
          (!r.fills ? '' : r.fills.length ? `<small class="imp-fill">Empty now, in the file: ${esc(r.fills.join(', '))}</small>`
            : '<small class="imp-dupe">Nothing new in the file</small>') +
          notes +
          (r.updateError && !r.fills?.length ? `<small class="imp-why">Can't update: ${esc(r.updateError)}</small>` : '');
      }
      if (r.repeatOf) return `${badge('Double entry', 'amber', 'copy')}<small class="imp-dupe">Same as row ${sheetRow(r.repeatOf - 1)}</small>${notes}`;
      return badge(r.error, 'red long', 'close') + (r.canAdd ? notes || '<small class="imp-dupe">Can be added as a new one</small>' : '');
    };
    const sheetRow = (i) => state.rows[i]?.n ?? i + 1;
    const adding = count('add') + count('again') + count('loose');
    const filling = count('fill');
    const updating = count('update') + count('move');
    result.innerHTML = `<h3 class="imp-h">Check</h3>${folders ? folderNote(checked) : ''}
      <div class="imp-sum">
        <span class="badge green">${icon('plus')}${plural(checked.rows.filter((r) => r.ok).length, `new ${config.noun}`)}</span>
        ${dupes ? `<span class="badge blue">${icon('copy')}${dupes} already registered</span>` : ''}
        ${repeats ? `<span class="badge amber">${icon('copy')}${repeats} double ${repeats === 1 ? 'entry' : 'entries'}</span>
          <button class="btn sm" data-repeats="again">Add double entries</button><button class="btn sm ghost" data-repeats="out">Leave out</button>` : ''}
        ${problems ? `<span class="badge red">${icon('close')}${plural(problems, 'row')} with a problem</span>` : ''}
        ${addable ? `<button class="btn sm" data-loose="loose">Add ${addable === problems ? 'them' : `${addable} of them`} anyway</button><button class="btn sm ghost" data-loose="out">Leave out</button>` : ''}
        ${copies.length ? `<button class="btn sm" data-copies>Add ${plural(copies.length, 'row')} to the client registered first</button>` : ''}
        ${canFill ? `<span class="badge blue">${icon('copy')}${plural(canFill, config.noun)} with empty details the file has</span>` : ''}
        ${canFill || canUpdate ? `<span class="sp"></span>${canFill ? `<button class="btn sm" data-all="fill">Fill all ${canFill}</button>` : ''}${
          canUpdate ? `<button class="btn sm" data-all="update">Update all ${canUpdate}</button>` : ''}<button class="btn sm ghost" data-all="skip">Skip all</button>` : ''}
      </div>
      ${table(['Row', 'Result', ...config.columns.map(([h]) => h), 'What to do'], checked.rows.map((r, i) =>
        `<tr class="${plan[i] === 'out' ? 'imp-out' : ''}"><td>${sheetRow(i)}</td><td>${status(r)}</td>${config.columns.map(([, cell]) => `<td>${cell(r)}</td>`).join('')}<td>${what(r, i)}</td></tr>`)).replace('class="tbl"', 'class="tbl imp-check"')}
      <div class="actions"><button class="btn pri" data-import ${adding + filling + updating ? '' : 'disabled'}>${[adding && `Add ${plural(adding, config.noun)}`, filling && `Fill ${filling}`, updating && `Update ${updating}`].filter(Boolean).join(' · ') || 'Nothing to import'}</button></div>`;
    $$('[data-plan]', result).forEach((sel) => sel.addEventListener('change', () => {
      plan[Number(sel.dataset.plan)] = sel.value;
      drawResult(checked, records, plan);
    }));
    const recheck = () => busy(null, () => check({ rows: checked.rows, plan }));
    $$('[data-client]', result).forEach((sel) => sel.addEventListener('change', () => {
      const i = Number(sel.dataset.client);
      // Rows of the same request (SRF no.) are the same hospital: one choice settles them all.
      const same = (j) => j === i || (records[i].srf && records[j].srf === records[i].srf && records[j].client === records[i].client
        && checked.rows[j].clients?.some((c) => c.id === Number(sel.value)) && !state.picks.has(j));
      if (sel.value) checked.rows.forEach((r, j) => { if (same(j)) state.picks.set(j, Number(sel.value)); });
      else state.picks.delete(i);
      recheck();
    }));
    $$('[data-edit]', result).forEach((sel) => sel.addEventListener('change', () => {
      const i = Number(sel.dataset.edit);
      if (!sel.value) { state.edits.delete(i); recheck(); return; }
      sel.value = '';
      complete(i, checked, records, plan);
    }));
    const settle = $('[data-copies]', result);
    if (settle) settle.addEventListener('click', () => {
      copies.forEach((i) => state.picks.set(i, checked.rows[i].clients[0].id));
      recheck();
    });
    $$('[data-all]', result).forEach((b) => b.addEventListener('click', () => {
      const can = { fill: (r) => r.fills?.length, update: (r) => !r.updateError, skip: (r) => r.fills?.length || !r.updateError }[b.dataset.all];
      checked.rows.forEach((r, i) => { if (r.duplicate && can(r)) plan[i] = b.dataset.all; });
      drawResult(checked, records, plan);
    }));
    $$('[data-repeats]', result).forEach((b) => b.addEventListener('click', () => {
      checked.rows.forEach((r, i) => { if (r.repeatOf) plan[i] = b.dataset.repeats; });
      drawResult(checked, records, plan);
    }));
    $$('[data-loose]', result).forEach((b) => b.addEventListener('click', () => {
      checked.rows.forEach((r, i) => { if (r.canAdd) plan[i] = b.dataset.loose; });
      drawResult(checked, records, plan);
    }));
    $('[data-import]', result).addEventListener('click', (e) => busy(e.target, () => save(records, plan)));
    if (folders) wireFolderNote();
  }

  /** Asks for what keeps row `i` from being added, and closes once the server accepts the row. */
  function complete(i, checked, records, plan) {
    const shown = config.fields.filter((f) => f.required || state.mapping.includes(f.key));
    modal({
      title: `Add row ${state.rows[i]?.n ?? i + 1}`, submit: 'Add',
      body: `<p class="imp-why" role="alert" data-why>${esc(checked.rows[i].error)}</p>${shown.map((f) =>
        field(f.key, f.label, input(f.key, records[i][f.key] ?? '', f.secret ? 'type="password" autocomplete="off"' : 'autocomplete="off"'), { required: f.required })).join('')}`,
      onSubmit: async () => {
        state.edits.set(i, Object.fromEntries(shown.map((f) => [f.key, $(`#modal [name="${CSS.escape(f.key)}"]`).value])));
        const now = await check({ rows: checked.rows, plan });
        const row = now?.rows[i];
        // Another choice (which client, an existing record) is then made in the table.
        if (!row || row.ok || row.clients || row.canAdd || row.duplicate || row.repeatOf) return;
        $('#modal [data-why]').textContent = row.error;
        refuse(null, row.error);
      }
    });
  }

  /* ---------- Folders (clients) ---------- */

  /** Where the new rows go, how many into each folder, and the Types that name no folder yet. */
  function folderNote(checked) {
    const into = folders.into;
    const hasType = state.mapping.includes('type');
    const blank = folders.blank
      ? (hasType ? `. A blank Type goes into <b>${esc(folders.blank)}</b>` : `. There is no Type column, so every new client goes into <b>${esc(folders.blank)}</b>`)
      : '. A row with a blank Type is left out: open a folder and import there instead';
    const where = !into
      ? `Each new client goes into the folder its <b>Type</b> column names${blank}.`
      : !hasType || !sheetType ? `Every new client goes into <b>${esc(into.name)}</b>.`
        : `Each new client goes into the folder its <b>Type</b> column names. A blank Type goes into <b>${esc(into.name)}</b>.`;
    const choice = into && hasType ? `<div class="imp-fold-pick" role="radiogroup" aria-label="Which folder">
        <label class="check"><input type="radio" name="imp-fold" value="here" ${sheetType ? '' : 'checked'}> Put all in ${esc(into.name)}</label>
        <label class="check"><input type="radio" name="imp-fold" value="sheet" ${sheetType ? 'checked' : ''}> Use the sheet's Type column</label></div>` : '';
    const counts = new Map();
    checked.rows.forEach((r) => { if (r.ok && r.folder) counts.set(r.folder, (counts.get(r.folder) || 0) + 1); });
    const unknown = [...new Set(checked.rows.map((r) => r.unknownType).filter(Boolean))];
    return `<div class="imp-fold">
        <p>${icon('folder')}<span>${where}</span></p>${choice}
        ${counts.size ? `<div class="imp-fold-counts">${[...counts].map(([name, n]) => `<span class="badge">${esc(name)} · ${n}</span>`).join('')}</div>` : ''}
        ${unknown.map((t) => `<div class="note amber">${icon('alert')}<span>No folder is called <b>${esc(t)}</b>, so ${plural(checked.rows.filter((r) => r.unknownType === t).length, 'row')} cannot go in.</span>
          <button type="button" class="btn sm" data-new-folder="${esc(t)}">Create folder “${esc(t.slice(0, 40))}”</button></div>`).join('')}
      </div>`;
  }

  function wireFolderNote() {
    $$('input[name="imp-fold"]', result).forEach((radio) => radio.addEventListener('change', () => {
      sheetType = radio.value === 'sheet';
      busy(null, check);
    }));
    $$('[data-new-folder]', result).forEach((b) => b.addEventListener('click', () => busy(b, async () => {
      const name = b.dataset.newFolder.replace(/\s+/g, ' ').trim().slice(0, 40);
      await folders.create(name);
      toast(`Folder ${name} created`);
      await check();
    })));
  }

  async function save(records, plan) {
    const send = [];
    plan.forEach((p, i) => {
      if (p === 'add') send.push({ ...records[i] });
      if (p === 'again') send.push({ ...records[i], _mode: 'again' });
      if (p === 'loose') send.push({ ...records[i], _mode: 'loose' });
      if (p === 'fill') send.push({ ...records[i], _mode: 'fill' });
      if (p === 'update') send.push({ ...records[i], _mode: 'update' });
      if (p === 'move') send.push({ ...records[i], _mode: 'update', _move: '1' });
    });
    const saved = await ask({ rows: send, dryRun: false, source: state.file });
    config.onSaved?.();
    const skipped = plan.filter((p) => p === 'skip').length;
    const failed = saved.rows.filter((r) => !r.ok);
    // Clients: the rows wait in the administrator's Approvals and are saved only when approved there.
    const queued = saved.queued !== undefined;
    const parts = queued ? [saved.queued && `${plural(saved.queued, 'row')} sent for approval`, skipped && `${skipped} skipped`].filter(Boolean)
      : [saved.imported && `${plural(saved.imported, config.noun)} added`,
        saved.filled && `${plural(saved.filled, config.noun)} had empty details filled`, saved.updated && `${saved.updated} updated`,
        skipped && `${skipped} skipped`].filter(Boolean);
    mapBox.innerHTML = '';
    result.innerHTML = `<div class="imp-done ${failed.length ? 'amber' : ''}">
        <span class="imp-done-ic">${icon(failed.length ? 'alert' : 'check')}</span>
        <div><b>${esc(parts.join(' · ') || 'Nothing was imported')}</b>
        ${failed.length ? `<p>${failed.map((r) => esc(`${r.name || r.serialNo || `Row ${r.row}`}: ${r.error}`)).join('<br>')}</p>` : (queued ? '<p>Nothing is saved yet: an administrator approves each row under Approvals.</p>' : '<p>Everything in the file is in the system now.</p>')}
        <div class="actions">${config.inline ? `<button type="button" class="btn pri" data-imp-finish>${esc(config.done.label)}</button>` : `<a class="btn pri" href="${config.done.href}">${esc(config.done.label)}</a>`}<button class="btn" data-again>Import another file</button></div></div>
      </div>`;
    $('[data-again]', result).addEventListener('click', () => importWizard(box, config));    const finish = $('[data-imp-finish]', result);
    if (finish) finish.addEventListener('click', () => config.onDone());
    toast(parts.join(' · ') || 'Nothing was imported');
  }

  const closeKey = $('[data-imp-close]', box);
  if (closeKey) closeKey.addEventListener('click', () => config.onClose());

  /* ---------- Getting the file ---------- */
  $('[data-file]', box).addEventListener('change', (e) => { const [file] = e.target.files; if (file) open(file); e.target.value = ''; });
  ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('over')));
  drop.addEventListener('drop', (e) => { e.preventDefault(); const [file] = e.dataTransfer.files; if (file) open(file); });
  $('[data-paste-open]', box).addEventListener('click', (e) => {
    const pasteBox = $('[data-paste-box]', box);
    pasteBox.hidden = !pasteBox.hidden;
    e.currentTarget.setAttribute('aria-expanded', String(!pasteBox.hidden));
    if (!pasteBox.hidden) $('[data-text]', box).focus();
  });
  $('[data-paste]', box).addEventListener('click', () => {
    const grid = parseGrid($('[data-text]', box).value);
    if (!grid.length) { source.innerHTML = `<div class="note amber">${icon('alert')}Paste a heading row and at least one row</div>`; return; }
    start({ file: 'Pasted cells', sheets: [{ name: 'Pasted', rows: grid }], sheet: 0 });
  });
  $('[data-sample]', box).addEventListener('click', () => start({ file: 'Sample rows', sheets: [{ name: 'Sample', rows: parseGrid(config.sample) }], sheet: 0 }));
}
