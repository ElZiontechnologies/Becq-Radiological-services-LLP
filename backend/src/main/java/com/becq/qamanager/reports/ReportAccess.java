package com.becq.qamanager.reports;

import java.util.Set;

import com.becq.qamanager.auth.SessionUser;

/**
 * Who may do what with QA reports. The same rules decide which buttons the screen shows and what the
 * API allows.
 * <ul>
 * <li>Administrators and Technical Managers: everything, including review, issue and amendments, but never authorise
 * a report they tested themselves.</li>
 * <li>QA Engineers: start a test on a visit they are assigned to, edit and submit the tests of their visits, see every
 * report, record eLORA uploads.</li>
 * <li>Only the engineer a test's visit is assigned to edits and submits it, whatever their role, and not once the
 * visit is cancelled; an amendment has no visit and is edited and submitted by an administrator or technical
 * manager.</li>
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

	private static final Set<String> AUTHORISERS = Set.of(ADMIN, TECHNICAL_MANAGER);
	private static final Set<String> TESTERS = Set.of(ADMIN, TECHNICAL_MANAGER, ENGINEER);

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
	 * Edit a draft or a returned report: a test started from a visit only by the engineer the visit is assigned to
	 * (reviewers return it rather than change it); an amendment by a reviewer; an older test without a visit by who
	 * started it or a reviewer.
	 */
	static boolean canEdit(SessionUser user, ReportRecord report) {
		if (!ReportStatus.EDITABLE.contains(report.status()) || !canTest(user)) {
			return false;
		}
		if (report.visitId() != null) {
			return isAssigned(user, report);
		}
		return canAuthorise(user) || (report.createdBy() != null && report.createdBy() == user.id());
	}

	/**
	 * Withdraw a draft or a returned report (it is never deleted: it keeps its number): whoever may edit it, and a
	 * reviewer.
	 */
	static boolean canWithdraw(SessionUser user, ReportRecord report) {
		return canEdit(user, report) || (ReportStatus.EDITABLE.contains(report.status()) && canAuthorise(user));
	}

	/** Submit a draft or a returned report for review: only the visit's engineer, or a reviewer for an amendment. */
	static boolean canSubmit(SessionUser user, ReportRecord report) {
		if (!ReportStatus.EDITABLE.contains(report.status()) || !canTest(user)) {
			return false;
		}
		if (report.visitId() != null) {
			return isAssigned(user, report);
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

	/**
	 * Authorise a submitted report: a reviewer who did not test it. A report submitted before submitters were recorded
	 * is not authorised by anyone: it is returned and submitted again.
	 */
	static boolean canIssue(SessionUser user, ReportRecord report) {
		return canReview(user, report) && submitterKnown(report) && !isTester(user, report);
	}

	static boolean submitterKnown(ReportRecord report) {
		return report.submittedBy() != null;
	}

	/** Submitted the report, or is the engineer of its visit. */
	static boolean isTester(SessionUser user, ReportRecord report) {
		return (report.submittedBy() != null && report.submittedBy() == user.id()) || isAssigned(user, report);
	}

	static boolean canAmend(SessionUser user, ReportRecord report) {
		return report.status() == ReportStatus.ISSUED && canAuthorise(user);
	}

	static boolean canRecordElora(SessionUser user, ReportRecord report) {
		return report.status() == ReportStatus.ISSUED && canTest(user);
	}
}
