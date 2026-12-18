package com.becq.qamanager.reports;

import java.util.Set;

import com.becq.qamanager.auth.SessionUser;

/**
 * Who may do what with QA reports. The same rules decide which buttons the screen shows and what the
 * API allows.
 * <ul>
 * <li>Administrators and Technical Managers: everything, including review, issue and amendments, but never authorise
 * a report they tested themselves.</li>
 * <li>QA Engineers and Office / Report Staff: start, edit and submit tests, see every report, record eLORA uploads;
 * never review or sign.</li>
 * <li>Anyone who may test works on the shared queue (PRD section 9): being assigned to the visit is not needed. A
 * test is not edited or submitted once its visit is cancelled; an amendment has no visit and is edited and submitted
 * by an administrator or technical manager.</li>
 * <li>A report is never deleted: one that will not be issued is withdrawn.</li>
 * <li>Accounts and Viewers: see and print issued reports.</li>
 * <li>Only administrators change the report settings.</li>
 * </ul>
 */
final class ReportAccess {

	// Role names as stored in app_user.role. TECHNICAL_MANAGER is accepted here for when that role is added.
	private static final String ADMIN = "ADMIN";
	private static final String TECHNICAL_MANAGER = "TECHNICAL_MANAGER";
	private static final String ENGINEER = "ENGINEER";
	private static final String REPORT_STAFF = "REPORT_STAFF";

	private static final Set<String> AUTHORISERS = Set.of(ADMIN, TECHNICAL_MANAGER);
	private static final Set<String> TESTERS = Set.of(ADMIN, TECHNICAL_MANAGER, ENGINEER, REPORT_STAFF);

	private ReportAccess() {
	}

	static boolean canAuthorise(SessionUser user) {
		return AUTHORISERS.contains(user.role());
	}

	/** May create reports and see drafts and reports awaiting review. */
	static boolean canTest(SessionUser user) {
		return TESTERS.contains(user.role());
	}

	static boolean canManageSettings(SessionUser user) {
		return ADMIN.equals(user.role());
	}

	static boolean canView(SessionUser user, ReportRecord report) {
		return canView(user, report.status());
	}

	static boolean canView(SessionUser user, ReportStatus status) {
		return canTest(user) || ReportStatus.ISSUED_OR_SUPERSEDED.contains(status);
	}

	/**
	 * Edit a draft or a returned report: a test started from a visit by any tester while the visit stands; an amendment
	 * by a reviewer; an older test without a visit by who started it or a reviewer.
	 */
	static boolean canEdit(SessionUser user, ReportRecord report) {
		if (!ReportStatus.EDITABLE.contains(report.status()) || !canTest(user)) {
			return false;
		}
		if (report.visitId() != null) {
			return !report.visitCancelled();
		}
		return canAuthorise(user) || (report.createdBy() != null && report.createdBy() == user.id());
	}

	/**
	 * Withdraw a draft or a returned report (it is never deleted: it keeps its number): who started it, the visit's
	 * engineer, and a reviewer.
	 */
	static boolean canWithdraw(SessionUser user, ReportRecord report) {
		return ReportStatus.EDITABLE.contains(report.status()) && (canAuthorise(user)
				|| (canEdit(user, report) && (isAssigned(user, report) || isCreator(user, report))));
	}

	/** Submit a draft or a returned report for review: any tester, or a reviewer for an amendment. */
	static boolean canSubmit(SessionUser user, ReportRecord report) {
		if (!ReportStatus.EDITABLE.contains(report.status()) || !canTest(user)) {
			return false;
		}
		if (report.visitId() != null) {
			return !report.visitCancelled();
		}
		return report.isAmendment() && canAuthorise(user);
	}

	private static boolean isAssigned(SessionUser user, ReportRecord report) {
		return report.visitEngineerId() != null && report.visitEngineerId() == user.id();
	}

	/** Return a submitted report. */
	static boolean canReview(SessionUser user, ReportRecord report) {
		return report.status() == ReportStatus.SUBMITTED && canAuthorise(user);
	}

	/** Pass the technical review of a submitted report: a reviewer who neither tested nor prepared it. */
	static boolean canPass(SessionUser user, ReportRecord report) {
		return canReview(user, report) && !report.reviewed() && submitterKnown(report) && !isTester(user, report);
	}

	/**
	 * Sign and issue a report that passed its review: an authoriser who did not test or prepare it. A report submitted
	 * before submitters were recorded is not authorised by anyone: it is returned and submitted again.
	 */
	static boolean canIssue(SessionUser user, ReportRecord report) {
		return canReview(user, report) && report.reviewed() && submitterKnown(report) && !isTester(user, report);
	}

	static boolean submitterKnown(ReportRecord report) {
		return report.submittedBy() != null;
	}

	private static boolean isCreator(SessionUser user, ReportRecord report) {
		return report.createdBy() != null && report.createdBy() == user.id();
	}

	/** Started or submitted the report, or is the engineer of its visit. */
	static boolean isTester(SessionUser user, ReportRecord report) {
		return (report.submittedBy() != null && report.submittedBy() == user.id()) || (!report.isAmendment() && isCreator(user, report))
				|| isAssigned(user, report);
	}

	static boolean canAmend(SessionUser user, ReportRecord report) {
		return report.status() == ReportStatus.ISSUED && canAuthorise(user);
	}

	static boolean canRecordElora(SessionUser user, ReportRecord report) {
		return report.status() == ReportStatus.ISSUED && canTest(user);
	}
}
