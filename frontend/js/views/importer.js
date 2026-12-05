/*
 * The Excel import wizard that Clients and Equipment share: 1 Upload → 2 Match columns → 3 Check → 4 Import.
 * Any sheet works: each of its columns is matched to one of our fields (guessed, remembered from last time, or chosen),
 * Check runs every row through the server's own rules without saving, and rows that are already registered can be
 * skipped or used to update the record.
 */
import { $, $$, badge, busy, esc, icon, pageHead, plural, post, refuse, table, toast } from '../core.js';
import { parseGrid } from '../cells.js';
import { bodyRows, guess, headingRow, missingFields, norm, toRecord } from '../import-match.js';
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
  return [{ name: file.name, rows: parseGrid(await file.text()) }];
}

/**
 * config: { kind, title, back, noun, endpoint, fields: [{ key, label, required, aliases }], columns: [[heading, row → html]],
 *           done: { href, label }, sample, hint }
 */
export function importWizard(box, config) {
  const required = config.fields.filter((f) => f.required);
  const byKey = (key) => config.fields.find((f) => f.key === key);
  box.innerHTML = pageHead(config.title, `<a class="btn" href="${config.back}">Back</a>`) +
    `<ol class="steps"><li class="on">1 Upload</li><li>2 Match columns</li><li>3 Check</li><li>4 Import</li></ol>
    <div class="imp">
      <label class="imp-drop" data-drop>
        <input type="file" accept=".xlsx,.xlsm,.csv,.tsv,.txt" hidden data-file>
        <span class="imp-drop-ic">${icon('upload')}</span>
        <b>Drop an Excel or CSV file here</b>
        <span>or <u>choose a file</u> · .xlsx or .csv · any columns, in any order</span>
      </label>
      <div class="imp-alt">
        <details><summary>Paste cells from Excel instead</summary>
          <textarea class="paste" data-text rows="6" aria-label="Cells to import" spellcheck="false"></textarea>
          <div class="actions"><button class="btn" data-paste>Use pasted cells</button></div>
        </details>
        <button class="btn ghost sm" data-sample>Try sample rows</button>
      </div>
      <p class="sub">${config.hint} Needed: ${required.map((f) => `<b>${esc(f.label)}</b>${f.fallback ? ` (or ${esc(byKey(f.fallback).label)})` : ''}`).join(', ')}.</p>
      <div data-source></div>
      <div data-map></div>
      <div data-result></div>
    </div>`;

  const steps = (n) => $$('.steps li', box).forEach((li, i) => li.classList.toggle('on', i < n));
  const source = $('[data-source]', box);
  const mapBox = $('[data-map]', box);
  const result = $('[data-result]', box);
  const drop = $('[data-drop]', box);
  let state = null; // { file, sheets, sheet, at, headers, rows, mapping, how }

  async function open(file) {
    try {
      const sheets = await readFile(file);
      const sheet = Math.max(0, sheets.findIndex((s) => s.rows.some((r) => r.some((c) => c))));
      start({ file: file.name, sheets, sheet });
    } catch (error) {
      source.innerHTML = `<div class="note amber">${icon('alert')}${esc(error.message || 'This file could not be read')}</div>`;
      mapBox.innerHTML = result.innerHTML = '';
    }
  }

  function start(next) {
    state = { ...next, at: headingRow(next.sheets[next.sheet].rows) };
    drop.classList.add('compact');
    $('b', drop).textContent = 'Drop another file to replace it';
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
    drawSource();
    drawMap();
  }

  function drawSource() {
    const { sheets } = state;
    const headingChoices = sheets[state.sheet].rows.slice(0, 15).map((r, i) =>
      `<option value="${i}" ${i === state.at ? 'selected' : ''}>Row ${i + 1}${r.some((c) => c) ? ` · ${esc(r.filter((c) => c).slice(0, 3).join(', ').slice(0, 40))}` : ''}</option>`).join('');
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
    result.innerHTML = '';
    steps(2);
    const options = (chosen) => `<option value="">— Skip this column —</option>` + config.fields.map((f) =>
      `<option value="${f.key}" ${f.key === chosen ? 'selected' : ''}>${esc(f.label)}${f.required ? ' *' : ''}</option>`).join('');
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
        <td class="imp-samples">${samples.length ? samples.map((s) => `<span>${esc(s.slice(0, 40))}</span>`).join('') : '<i>empty</i>'}</td>
        <td class="imp-arrow">${icon('arrow')}</td>
        <td><select data-col="${i}" aria-label="Field for ${esc(h || `column ${letter(i)}`)}">${options(state.mapping[i])}</select></td>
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
      state.mapping[i] = sel.value;
      state.how[i] = '';
      drawMap();
    }));
    $('[data-check]', mapBox).addEventListener('click', (e) => busy(e.target, check));
  }

  async function check() {
    const records = state.rows.map((r) => toRecord(r.cells, state.mapping, config.fields));
    if (!records.length) refuse(null, `There are no ${config.noun}s under the heading row`);
    remember(config.kind, state.headers, state.mapping, state.how);
    const checked = await post(config.endpoint, { rows: records, dryRun: true });
    steps(3);
    // What to do with each row: add it, update the registered one, or leave it out.
    const plan = checked.rows.map((r) => (r.ok ? 'add' : r.duplicate && !r.updateError ? 'skip' : 'out'));
    drawResult(checked, records, plan);
    result.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function drawResult(checked, records, plan) {
    const count = (what) => plan.filter((p) => p === what).length;
    const dupes = checked.rows.filter((r) => r.duplicate).length;
    const canUpdate = checked.rows.filter((r) => r.duplicate && !r.updateError).length;
    const problems = checked.rows.filter((r) => !r.ok && !r.duplicate).length;
    const what = (r, i) => {
      if (r.ok) return `<span class="imp-do add">${icon('plus')}Add</span>`;
      if (r.duplicate && !r.updateError) {
        return `<select data-plan="${i}" class="imp-plan ${plan[i]}"><option value="skip" ${plan[i] === 'skip' ? 'selected' : ''}>Skip</option><option value="update" ${plan[i] === 'update' ? 'selected' : ''}>Update it</option></select>`;
      }
      return `<span class="imp-do">Left out</span>`;
    };
    const status = (r) => {
      if (r.ok) return badge('New', 'green', 'check');
      if (r.duplicate) {
        return `${badge('Already registered', 'blue', 'copy')}<small class="imp-dupe">${esc(r.existing || '')}</small>` +
          (r.updateError ? `<small class="imp-why">Can't update: ${esc(r.updateError)}</small>` : '');
      }
      return badge(r.error, 'red long', 'close');
    };
    const sheetRow = (i) => state.rows[i]?.n ?? i + 1;
    const adding = count('add');
    const updating = count('update');
    result.innerHTML = `<h3 class="imp-h">Check</h3>
      <div class="imp-sum">
        <span class="badge green">${icon('plus')}${plural(checked.rows.filter((r) => r.ok).length, `new ${config.noun}`)}</span>
        ${dupes ? `<span class="badge blue">${icon('copy')}${dupes} already registered</span>` : ''}
        ${problems ? `<span class="badge red">${icon('close')}${plural(problems, 'row')} with a problem</span>` : ''}
        ${canUpdate ? `<span class="sp"></span><button class="btn sm" data-all="update">Update all ${canUpdate}</button><button class="btn sm ghost" data-all="skip">Skip all</button>` : ''}
      </div>
      ${table(['Row', 'Result', ...config.columns.map(([h]) => h), 'What to do'], checked.rows.map((r, i) =>
        `<tr class="${plan[i] === 'out' ? 'imp-out' : ''}"><td>${sheetRow(i)}</td><td>${status(r)}</td>${config.columns.map(([, cell]) => `<td>${cell(r)}</td>`).join('')}<td>${what(r, i)}</td></tr>`)).replace('class="tbl"', 'class="tbl imp-check"')}
      <div class="actions"><button class="btn pri" data-import ${adding + updating ? '' : 'disabled'}>${[adding && `Add ${plural(adding, config.noun)}`, updating && `Update ${updating}`].filter(Boolean).join(' · ') || 'Nothing to import'}</button></div>`;
    $$('[data-plan]', result).forEach((sel) => sel.addEventListener('change', () => {
      plan[Number(sel.dataset.plan)] = sel.value;
      drawResult(checked, records, plan);
    }));
    $$('[data-all]', result).forEach((b) => b.addEventListener('click', () => {
      checked.rows.forEach((r, i) => { if (r.duplicate && !r.updateError) plan[i] = b.dataset.all; });
      drawResult(checked, records, plan);
    }));
    $('[data-import]', result).addEventListener('click', (e) => busy(e.target, () => save(records, plan)));
  }

  async function save(records, plan) {
    const send = [];
    plan.forEach((p, i) => {
      if (p === 'add') send.push({ ...records[i] });
      if (p === 'update') send.push({ ...records[i], _mode: 'update' });
    });
    const saved = await post(config.endpoint, { rows: send, dryRun: false });
    steps(4);
    const skipped = plan.filter((p) => p === 'skip').length;
    const failed = saved.rows.filter((r) => !r.ok);
    const parts = [saved.imported && `${plural(saved.imported, config.noun)} added`, saved.updated && `${saved.updated} updated`,
      skipped && `${skipped} skipped`].filter(Boolean);
    mapBox.innerHTML = '';
    result.innerHTML = `<div class="imp-done ${failed.length ? 'amber' : ''}">
        <span class="imp-done-ic">${icon(failed.length ? 'alert' : 'check')}</span>
        <div><b>${esc(parts.join(' · ') || 'Nothing was imported')}</b>
        ${failed.length ? `<p>${failed.map((r) => esc(`${r.name || r.serialNo || `Row ${r.row}`}: ${r.error}`)).join('<br>')}</p>` : '<p>Everything in the file is in the system now.</p>'}
        <div class="actions"><a class="btn pri" href="${config.done.href}">${esc(config.done.label)}</a><button class="btn" data-again>Import another file</button></div></div>
      </div>`;
    $('[data-again]', result).addEventListener('click', () => importWizard(box, config));
    toast(parts.join(' · ') || 'Nothing was imported');
  }

  /* ---------- Getting the file ---------- */
  $('[data-file]', box).addEventListener('change', (e) => { const [file] = e.target.files; if (file) open(file); e.target.value = ''; });
  ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('over')));
  drop.addEventListener('drop', (e) => { e.preventDefault(); const [file] = e.dataTransfer.files; if (file) open(file); });
  $('[data-paste]', box).addEventListener('click', () => {
    const grid = parseGrid($('[data-text]', box).value);
    if (!grid.length) { source.innerHTML = `<div class="note amber">${icon('alert')}Paste a heading row and at least one row</div>`; return; }
    start({ file: 'Pasted cells', sheets: [{ name: 'Pasted', rows: grid }], sheet: 0 });
  });
  $('[data-sample]', box).addEventListener('click', () => start({ file: 'Sample rows', sheets: [{ name: 'Sample', rows: parseGrid(config.sample) }], sheet: 0 }));
}
