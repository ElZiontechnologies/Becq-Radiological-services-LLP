// The QA form's section list as a pipeline: one node per section on a connecting line, ticked when the section
// passes, crossed when it fails, hollow while readings are still missing, a dash when it does not apply.
// The server judges each test as a whole (one PASS / FAIL per test, not per field), so a failed test marks the
// readings entered in its table as the ones to check; clicking its step scrolls there and blinks them in red.
// An instrument whose calibration had expired on the test date fails the Instruments step the same way.
import { $, $$ } from './ui.js';
import { indianDay } from '../dmy.js';

const TICK = '<svg class="pp-ok" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>';
const CROSS = '<svg class="pp-no" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>';
const DASH = '<svg class="pp-na" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 8h7"/></svg>';

/** The node inside a step: carries every icon, and its class (pass, fail, pending, na) shows one. */
export const NODE = `<span class="dot pp-node">${TICK}${CROSS}${DASH}</span>`;

const WORDS = { pass: 'passed', fail: 'failed', pending: 'readings missing', na: 'not applicable' };

/** One status for a test from its results, as the test's own chip shows it. */
const testState = (t) => {
  const s = t.results.map((x) => x.status);
  return s.includes('FAIL') ? 'fail' : s.includes('PENDING') ? 'pending' : s.every((x) => x === 'NA') ? 'na' : 'pass';
};

const expired = (validUntil, testDate) => {
  if (!validUntil) return false;
  const ref = testDate || indianDay(new Date().toISOString());
  return new Date(validUntil + 'T00:00:00') < new Date(ref + 'T00:00:00');
};

/** The reading cells of a section to mark when it fails: inputs with a value in its tables, else all of them. */
function readings(section) {
  // Body cells only: the table heads hold labels (mA stations), not readings.
  const inputs = $$('.tt tbody :is(input, select)[data-path]', section);
  if (inputs.length) {
    const filled = inputs.filter((el) => String(el.value).trim() !== '');
    return filled.length ? filled : inputs;
  }
  // Read-only (in review): the entered values are plain text in the table.
  return $$('.tt tbody td:not(:first-child):not(.calc)', section).filter((td) => td.textContent.trim() && td.textContent.trim() !== '—');
}

/**
 * Sets every step's state from the latest evaluation and the details, marks the readings of failed sections,
 * and updates the progress line. Called after every draw and recalculation.
 */
export function paintPipeline(view, state, detailsDone) {
  const nav = $('.qa-nav.pipe', view);
  if (!nav) return;
  const steps = {};
  steps.details = detailsDone(state.details) ? 'pass' : 'pending';
  const insts = state.details.instruments || [];
  const late = insts.map((x, i) => (expired(x.validUntil, state.details.testDate) ? i : -1)).filter((i) => i >= 0);
  steps.inst = late.length ? 'fail' : insts.length ? 'pass' : 'pending';
  const ev = state.evaluation;
  (ev ? ev.tests : []).forEach((t) => { steps[t.key] = testState(t); });
  const tests = ev ? ev.tests.map((t) => steps[t.key]) : [];
  steps.summary = !ev ? 'pending' : tests.includes('fail') ? 'fail' : tests.includes('pending') ? 'pending' : 'pass';

  // The marks on the fields: cleared, then set again for what fails now.
  $$('.pp-bad', view).forEach((el) => el.classList.remove('pp-bad'));
  Object.entries(steps).forEach(([key, st]) => {
    const step = $(`[data-step="${key}"]`, nav);
    if (!step) return;
    const node = $('.pp-node', step);
    if (node.dataset.state !== st) {
      node.className = `dot pp-node ${st}`;
      node.dataset.state = st;
      // A fresh result pops once; the first paint of the page does not.
      if (nav.dataset.painted) { step.classList.remove('pp-pop'); void step.offsetWidth; step.classList.add('pp-pop'); }
    }
    step.classList.toggle('done', st === 'pass');
    step.classList.toggle('bad', st === 'fail');
    step.title = `${step.textContent.trim()}: ${WORDS[st]}`;
    if (st !== 'fail' || key === 'summary') return;
    const section = document.getElementById('sec-' + key);
    if (!section) return;
    const cells = key === 'inst' ? late.map((i) => $(`[data-inst="${i}|validUntil"]`, section)).filter(Boolean) : readings(section);
    cells.forEach((el) => el.classList.add('pp-bad'));
  });
  nav.dataset.painted = '1';

  // Progress: sections that passed out of those that apply.
  const counted = Object.entries(steps).filter(([k, s]) => k !== 'summary' && s !== 'na');
  const passed = counted.filter(([, s]) => s === 'pass').length;
  const failed = counted.filter(([, s]) => s === 'fail').length;
  const bar = $('.pp-progress', nav);
  if (bar) {
    $('b', bar).textContent = `${passed} / ${counted.length}`;
    $('small', bar).textContent = failed ? `${failed} failed` : passed === counted.length ? 'All passed' : 'passed';
    bar.classList.toggle('bad', failed > 0);
    bar.style.setProperty('--pp-done', counted.length ? String(passed / counted.length) : '0');
  }
}

/** Blinks the marked fields of a section in mild red, three times. */
export function blinkSection(key) {
  const section = document.getElementById('sec-' + key);
  if (!section) return;
  $$('.pp-bad', section).forEach((el) => {
    el.classList.remove('pp-blink');
    void el.offsetWidth;
    el.classList.add('pp-blink');
    el.addEventListener('animationend', () => el.classList.remove('pp-blink'), { once: true });
  });
}

/** The nearest ancestor that scrolls (the page area), else the document. */
function scrollerOf(el) {
  for (let e = el.parentElement; e; e = e.parentElement) {
    if (e.scrollHeight > e.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)) return e;
  }
  return document.scrollingElement;
}

/**
 * Glides a section to the top of its scroller, then calls done. Drawn frame by frame: the browser's own smooth
 * scroll was cancelled when started from a click here, and this way the blink can wait for the arrival.
 */
function glideTo(section, done) {
  const box = scrollerOf(section);
  const margin = parseFloat(getComputedStyle(section).scrollMarginTop) || 0;
  const from = box.scrollTop;
  const top = box === document.scrollingElement ? 0 : box.getBoundingClientRect().top;
  const to = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, from + section.getBoundingClientRect().top - top - margin));
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || Math.abs(to - from) < 2) { box.scrollTop = to; done(); return; }
  const ms = Math.min(700, 250 + Math.abs(to - from) * 0.15);
  const t0 = performance.now();
  const ease = (t) => 1 - (1 - t) ** 3;
  const step = (now) => {
    const t = Math.min(1, (now - t0) / ms);
    box.scrollTop = from + (to - from) * ease(t);
    if (t < 1) requestAnimationFrame(step); else done();
  };
  requestAnimationFrame(step);
}

/** Wire once per draw: a step glides its section in (a failed one then blinks its fields); the step in view is lit. */
export function wirePipeline(view) {
  const nav = $('.qa-nav.pipe', view);
  if (!nav) return;
  $$('[data-step]', nav).forEach((step) => {
    step.onclick = () => {
      const section = document.getElementById('sec-' + step.dataset.step);
      if (section) glideTo(section, () => { if (step.classList.contains('bad')) blinkSection(step.dataset.step); });
    };
  });
  const sections = $$('.qcard[id^="sec-"]', view);
  if (!('IntersectionObserver' in window) || !sections.length) return;
  const seen = new Map();
  const io = new IntersectionObserver((entries) => {
    if (!nav.isConnected) { io.disconnect(); return; }
    entries.forEach((e) => seen.set(e.target.id, e.isIntersecting ? e.intersectionRatio : 0));
    // The section nearest the top that is in view.
    const first = sections.find((s) => (seen.get(s.id) || 0) > 0);
    if (!first) return;
    $$('[data-step]', nav).forEach((step) => step.classList.toggle('here', 'sec-' + step.dataset.step === first.id));
  }, { rootMargin: '-10% 0px -55% 0px', threshold: [0, 0.01, 0.5, 1] });
  sections.forEach((s) => io.observe(s));
}
