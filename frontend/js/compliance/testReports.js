// BECQ's test reports, read from the QA & Reports module. They are only shown here, never added or changed.

import { MODALITIES } from '../core.js';
import { growingList } from './list.js';
import { fileCell, viewFile } from './ui.js';

/**
 * QA & Reports answers GET /api/qa-reports/test-reports?page=N with { items, total, page, pageSize }.
 * An item is { id, ulrNo, clientName, modality, make, model, serialNo, testDate, result: 'PASS' | 'FAIL',
 * nextDueDate, fileId, fileName }, dates as yyyy-mm-dd and the newest test first.
 */
const ENDPOINT = '/api/qa-reports/test-reports';
const RESULT = { PASS: ['valid', 'Pass'], FAIL: ['expired', 'Fail'] };
const HEADS = ['S.No', 'Client', 'Machine', 'ULR no.', 'Test date', 'Result', 'Next due', 'Test report'];
const pages = { open: 1 };

/** h = { ctx, fmtDate } from index.js */
export function renderTestReports(host, h) {
  const { esc, api } = h.ctx;
  host.innerHTML = `<div class="ph crm-ph"><div><h2>Test report</h2></div></div>
    <div data-list></div><div data-preview></div>`;
  const preview = host.querySelector('[data-preview]');
  const machine = (r) => [MODALITIES[r.modality] || r.modality, [r.make, r.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');

  growingList(host.querySelector('[data-list]'), {
    word: 'test report', none: 'No test reports yet.', pages: pages.open, keep: (n) => { pages.open = n; },
    heads: HEADS,
    fetch: async (page) => {
      const r = await api(`${ENDPOINT}?page=${page}`);
      // The QA & Reports module may not be live yet, so a missing page reads as an empty list.
      if (r.status === 404 || r.status === 501) return { items: [], total: 0, page: 1, pageSize: 10 };
      if (!r.ok) throw new Error((r.data && r.data.error) || 'Could not load test reports.');
      return r.data;
    },
    row: (r, no) => {
      const [tone, label] = RESULT[r.result] || ['', r.result || '–'];
      return `<tr>
        <td class="num">${no}</td>
        <td>${esc(r.clientName)}</td>
        <td>${esc(machine(r))}<div class="co-sub">${esc(r.serialNo)}</div></td>
        <td class="nw">${esc(r.ulrNo)}</td>
        <td class="nw">${h.fmtDate(r.testDate) || '–'}</td>
        <td><span class="co-badge ${tone}">${esc(label)}</span></td>
        <td class="nw">${h.fmtDate(r.nextDueDate) || '–'}</td>
        <td>${fileCell(r, esc, false)}</td></tr>`;
    },
    wire: (box, rows) => {
      box.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
        const row = rows.find((r) => r.id === Number(b.dataset.view));
        viewFile(preview, row, row.ulrNo, esc);
      }));
    }
  });
}
