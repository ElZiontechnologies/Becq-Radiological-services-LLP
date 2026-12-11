// QA & Reports module: the pages the app shell routes to. Everything draws inside a .qa-mod box,
// so the module's styles (css/reports.css) never reach other modules.
import '../../css/reports.css';
import { renderQaTesting } from './qa.js';
import { renderReports } from './list.js';
import { renderReportForm } from './form.js';
import { renderReportDocument } from './document.js';

const scoped = (box) => { box.classList.add('qa-mod'); return box; };

/** #qa, #qa/{modality} */
export const qaTestingPage = (box, to, me) => renderQaTesting(scoped(box), me, to.params[0], to.query);

/** #reports, #reports/{tab} */
export const reportsPage = (box, to, me) => renderReports(scoped(box), me, to.params[0]);

/** #report/{id} (entry form) and #report/{id}/print (printed report) */
export function reportPage(box, to, me) {
  const id = Number(to.params[0]);
  if (!Number.isInteger(id) || id < 1) { location.hash = '#qa'; return; }
  (to.params[1] === 'print' ? renderReportDocument : renderReportForm)(scoped(box), me, id);
}
