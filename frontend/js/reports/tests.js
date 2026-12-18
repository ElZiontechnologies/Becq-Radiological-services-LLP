// Entry tables for each QA test, shared by the entry form (editable) and the printed report (read-only).
import { esc } from './ui.js';

const get = (obj, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), obj);

/**
 * Builds the cell helpers for one test.
 * @param {string} key      test key, e.g. "kvptime"
 * @param {object} data     that test's readings
 * @param {boolean} editable
 * @param {object} calcs    calculated values from the server, keyed by cell
 */
export function cells(key, data, editable, calcs = {}) {
  return {
    data,
    editable,
    input(path, { text = false, placeholder = '' } = {}) {
      const v = get(data, path);
      if (!editable) return esc(v == null || v === '' ? '—' : v);
      return `<input class="${text ? 'txt' : ''}" data-path="${key}|${path}" value="${esc(v == null ? '' : v)}" inputmode="${text ? 'text' : 'decimal'}"${placeholder ? ` placeholder="${esc(placeholder)}"` : ''} maxlength="120">`;
    },
    select(path, options) {
      const v = get(data, path);
      const pairs = options.map((o) => (Array.isArray(o) ? o : [o, o]));
      if (!editable) { const hit = pairs.find((p) => p[0] === v); return esc(hit ? hit[1] : v || '—'); }
      return `<select class="qi" data-path="${key}|${path}">${pairs.map(([a, b]) => `<option value="${esc(a)}"${a === v ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
    },
    calc(k) { return `<span data-calc="${key}|${k}">${esc(calcs[k] || '—')}</span>`; }
  };
}

const params = (c, list) => `<div class="params">${list.map(([path, label, opts]) =>
  `<label>${esc(label)}${opts ? c.select(path, opts) : c.input(path)}</label>`).join('')}</div>`;

const range = (n) => [...Array(n).keys()];

/** The entry table of a test. {@code options} are the modality's settings for it (from /api/reports/modalities). */
export const BODIES = {
  congruence: (c) => params(c, [['ffd', 'FFD (cm)'], ['kvp', 'kVp'], ['mas', 'mAs']]) +
    `<table class="tt"><thead><tr><th>Dimension</th><th>Observed shift (cm)</th><th>% of FFD</th><th>Tolerance</th></tr></thead><tbody>
      <tr><td>|X| + |X′|</td><td>${c.input('x')}</td><td class="calc">${c.calc('px')}</td><td>≤ 2% of FFD</td></tr>
      <tr><td>|Y| + |Y′|</td><td>${c.input('y')}</td><td class="calc">${c.calc('py')}</td><td>≤ 2% of FFD</td></tr></tbody></table>`,

  beam: (c) => params(c, [['ffd', 'FFD (cm)'], ['kvp', 'kVp'], ['mas', 'mAs']]) +
    `<table class="tt"><thead><tr><th>Observation</th><th>Observed tilt (°)</th><th>Tolerance</th></tr></thead><tbody>
      <tr><td>Image of the two steel balls on the radiograph</td><td>${c.input('tilt')}</td><td>&lt; 1.5°</td></tr></tbody></table>`,

  focal: (c) => params(c, [['ffd', 'FFD (cm)']]) +
    `<table class="tt"><thead><tr><th>Focus</th><th>Stated (mm)</th><th>Measured (mm)</th><th>Allowed max (mm)</th></tr></thead><tbody>
      <tr><td>Small focus</td><td>${c.input('ss')}</td><td>${c.input('sm')}</td><td class="calc">${c.calc('sl')}</td></tr>
      <tr><td>Large focus</td><td>${c.input('ls')}</td><td>${c.input('lm')}</td><td class="calc">${c.calc('ll')}</td></tr></tbody></table>`,

  kvptime: (c) => params(c, [['ffd', 'FFD (cm)'], ['timeApplies', 'Irradiation time', ['Measured', 'Not applicable', 'Not feasible in this machine']]]) +
    `<div class="scroll"><table class="tt"><thead><tr><th rowspan="2">Applied kVp</th><th rowspan="2">Set time (s)</th>${range(3).map((s) => `<th colspan="2">${c.input('st.' + s, { text: true, placeholder: 'mA station' })}</th>`).join('')}<th rowspan="2">Avg kVp</th><th rowspan="2">Avg time (s)</th></tr>
      <tr>${range(3).map(() => '<th>kVp</th><th>Time (s)</th>').join('')}</tr></thead><tbody>
      ${c.data.rows.map((_, r) => `<tr><td>${c.input(`rows.${r}.kvp`)}</td><td>${c.input(`rows.${r}.time`)}</td>${range(3).map((s) => `<td>${c.input(`rows.${r}.m.${s}.kv`)}</td><td>${c.input(`rows.${r}.m.${s}.t`)}</td>`).join('')}<td class="calc">${c.calc('a' + r)}</td><td class="calc">${c.calc('t' + r)}</td></tr>`).join('')}
      </tbody></table></div>`,

  filtration: (c) => params(c, [['kvp', 'Measured at kVp']]) +
    `<table class="tt"><thead><tr><th>Parameter</th><th>Measured</th><th>Required minimum</th></tr></thead><tbody>
      <tr><td>Total filtration (mm Al)</td><td>${c.input('tf')}</td><td class="calc">${c.calc('req')}</td></tr>
      <tr><td>HVL (mm Al), optional</td><td>${c.input('hvl')}</td><td>—</td></tr></tbody></table>`,

  hvlm: (c) => params(c, [['kvp', 'kVp'], ['mas', 'mAs'], ['target', 'Target / filter', ['Mo/Mo', 'Mo/Rh', 'Rh/Rh', 'W/Rh', 'W/Al', 'W/Ag']]]) +
    `<table class="tt"><thead><tr><th>Parameter</th><th>Measured</th><th>Required minimum</th></tr></thead><tbody>
      <tr><td>First HVL (mm Al)</td><td>${c.input('hvl')}</td><td class="calc">${c.calc('req')}</td></tr>
      <tr><td>Compression device Al equivalence (mm), optional</td><td>${c.input('comp')}</td><td>—</td></tr></tbody></table>`,

  linearity: (c, o) => {
    const timer = o.unit === 'Timer';
    return params(c, [['ffd', 'FFD (cm)'], ['kvp', 'kVp'], ['time', timer ? 'mA' : 'Time (s)']]) +
      `<table class="tt"><thead><tr><th>${timer ? 'Time (s)' : esc(o.unit) + ' applied'}</th><th>Reading 1</th><th>Reading 2</th><th>Reading 3</th><th>Average (${esc(o.readingUnit)})</th><th>Output (${esc(o.readingUnit)}/${timer ? 's' : esc(o.unit)})</th></tr></thead><tbody>
      ${c.data.rows.map((_, r) => `<tr><td>${c.input(`rows.${r}.x`)}</td>${range(3).map((k) => `<td>${c.input(`rows.${r}.r.${k}`)}</td>`).join('')}<td class="calc">${c.calc('m' + r)}</td><td class="calc">${c.calc('q' + r)}</td></tr>`).join('')}
      <tr><td colspan="5" class="r">CoL = (X<sub>max</sub> − X<sub>min</sub>) ÷ (X<sub>max</sub> + X<sub>min</sub>)</td><td class="calc">${c.calc('col')}</td></tr></tbody></table>`;
  },

  consistency: (c, o) => params(c, [['ffd', 'FFD (cm)']]) +
    `<div class="scroll"><table class="tt"><thead><tr><th>Applied kVp</th><th>mAs</th>${range(o.readings).map((k) => `<th>Reading ${k + 1}</th>`).join('')}<th>Average (${esc(o.readingUnit)})</th><th>CoV</th></tr></thead><tbody>
      ${c.data.rows.map((_, r) => `<tr><td>${c.input(`rows.${r}.kvp`)}</td><td>${c.input(`rows.${r}.mas`)}</td>${range(o.readings).map((k) => `<td>${c.input(`rows.${r}.r.${k}`)}</td>`).join('')}<td class="calc">${c.calc('m' + r)}</td><td class="calc">${c.calc('v' + r)}</td></tr>`).join('')}
      </tbody></table></div>`,

  leakage: (c, o) => params(c, [['ffd', 'FFD (cm)'], ['kvp', 'kVp'], ['ma', o.currentUnit === 'mAs' ? 'mAs used' : 'mA / mAs used'], ['time', 'Time (s)'], ['workload', 'Workload (mA·min/h)']]) +
    `<table class="tt"><thead><tr><th>Location (${o.at5cm ? '5 cm from housing' : '1 m from focus'})</th><th>Left</th><th>Right</th><th>Front</th><th>Back</th><th>Top</th><th>Max (mR/h)</th><th>Leakage in 1 h (mR)</th></tr></thead><tbody>
      <tr><td>Tube housing</td>${range(5).map((k) => `<td>${c.input('tube.' + k)}</td>`).join('')}<td class="calc">${c.calc('mt')}</td><td class="calc">${c.calc('lt')}</td></tr>
      ${o.collimator ? `<tr><td>Collimator</td>${range(5).map((k) => `<td>${c.input('coll.' + k)}</td>`).join('')}<td class="calc">${c.calc('mc')}</td><td class="calc">${c.calc('lc')}</td></tr>` : ''}
      </tbody></table><div class="help">Maximum leakage = (workload × max mR/h) ÷ (60 × current used)</div>`,

  lowc: (c) => params(c, [['kvp', 'kVp']]) +
    `<table class="tt"><tbody><tr><td>Diameter of the smallest hole clearly resolved on the monitor (mm)</td><td class="w140">${c.input('val')}</td></tr></tbody></table>`,

  highc: (c) => params(c, [['kvp', 'kVp']]) +
    `<table class="tt"><tbody><tr><td>Bar strips resolved on the monitor (lp/mm)</td><td class="w140">${c.input('val')}</td></tr></tbody></table>`,

  tabletop: (c) =>
    `<table class="tt"><thead><tr><th>Focus to table top (cm)</th><th>Applied kVp</th><th>Applied mA</th><th>Exposure rate (cGy/min)</th><th>Mode</th></tr></thead><tbody>
      <tr><td>${c.input('dist')}</td><td>${c.input('kvp')}</td><td>${c.input('ma')}</td><td>${c.input('rate')}</td><td>${c.select('aec', ['Without AEC', 'With AEC'])}</td></tr></tbody></table>`,

  phantom: (c) => params(c, [['kvp', 'kVp'], ['mas', 'mAs']]) +
    `<table class="tt"><thead><tr><th>Object in mammography phantom</th><th>Number visible</th><th>Minimum</th></tr></thead><tbody>
      <tr><td>Fibres</td><td>${c.input('fib')}</td><td>4</td></tr><tr><td>Microcalcifications</td><td>${c.input('cal')}</td><td>3</td></tr><tr><td>Masses</td><td>${c.input('mass')}</td><td>3</td></tr></tbody></table>`,

  ctdi: (c) => params(c, [['kvp', 'kVp'], ['ma', 'mA']]) +
    `<table class="tt"><thead><tr><th>Stated CTDIw (mGy)</th><th>Measured CTDIw (mGy)</th><th>Deviation</th></tr></thead><tbody>
      <tr><td>${c.input('stated')}</td><td>${c.input('measured')}</td><td class="calc">${c.calc('dev')}</td></tr></tbody></table>`,

  survey: (c) => `<div class="params">
      <label>Survey meter calibration valid${c.select('valid', ['Yes', 'No'])}</label>
      <label class="wide">Survey meter make &amp; type${c.input('meter', { text: true })}</label>
      <label>Applied current (mA)${c.input('ma')}</label><label>Applied voltage (kVp)${c.input('kvp')}</label>
      <label>Exposure time (s)${c.input('time')}</label><label>Workload (mA·min/week)${c.input('workload')}</label></div>
    <table class="tt"><thead><tr><th>Location</th><th>Category</th><th>Max radiation level (mR/h)</th><th>Max level per week (mR/week)</th><th>Limit</th></tr></thead><tbody>
      ${c.data.rows.map((row, i) => `<tr><td>${c.input(`rows.${i}.n`, { text: true })}</td><td>${c.select(`rows.${i}.c`, [['worker', 'Radiation worker'], ['public', 'Member of public']])}</td><td>${c.input(`rows.${i}.v`)}</td><td class="calc">${c.calc('w' + i)}</td><td>${row.c === 'worker' ? '40' : '2'}</td></tr>`).join('')}
    </tbody></table>${c.editable ? '<button class="btn sm add-location" data-add-location>+ Add location</button>' : ''}
    <div class="help">Max level per week = (workload × max mR/h) ÷ (60 × mA used)</div>`
};
