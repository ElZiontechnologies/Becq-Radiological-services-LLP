// QA & Reports module: the pages the app shell routes to. Everything draws inside a .qa-mod box,
// so the module's styles (css/reports.css) never reach other modules.
import '../../css/reports.css';
import { renderQaTesting } from './qa.js';
import { renderReports } from './list.js';
import { renderReportForm } from './form.js';
import { renderReportDocument } from './document.js';
import { api, errorText } from './api.js';
import { esc } from './ui.js';

const scoped = (box) => { box.classList.add('qa-mod'); return box; };

/** #qa, #qa/{modality} */
export const qaTestingPage = (box, to, me) => renderQaTesting(scoped(box), me, to.params[0]);

/** #reports, #reports/{tab}; #qa-reports/new?equipment={id} starts a test for that machine (Start QA). */
export function reportsPage(box, to, me) {
  if (to.params[0] === 'new' && to.query.get('equipment')) return startForMachine(scoped(box), to.query.get('equipment'));
  return renderReports(scoped(box), me, to.params[0]);
}

/**
 * A test started from a machine is tied to it: the server takes its type and front page from the register. The page
 * is replaced in history, so Back does not start a second test.
 */
async function startForMachine(box, equipment) {
  const equipmentId = Number(equipment);
  if (!Number.isInteger(equipmentId) || equipmentId < 1) { location.replace('#qa'); return; }
  box.innerHTML = '<div class="muted">Starting the QA test…</div>';
  const r = await api('/api/reports', { method: 'POST', body: { equipmentId } });
  if (r.ok) location.replace('#report/' + r.data.id);
  else box.innerHTML = `<div class="banner">${esc(errorText(r, 'Could not start the QA test'))}</div>`;
}

/** #report/{id} (entry form) and #report/{id}/print (printed report) */
export function reportPage(box, to, me) {
  const id = Number(to.params[0]);
  if (!Number.isInteger(id) || id < 1) { location.hash = '#qa'; return; }
  (to.params[1] === 'print' ? renderReportDocument : renderReportForm)(scoped(box), me, id);
}
