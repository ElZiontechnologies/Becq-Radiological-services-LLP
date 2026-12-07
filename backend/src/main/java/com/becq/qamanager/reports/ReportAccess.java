package com.becq.qamanager.reports;

import java.util.Set;

import com.becq.qamanager.auth.SessionUser;

/**
 * Who may do what with QA reports. The same rules decide which buttons the screen shows and what the
 * API allows.
 * <ul>
 * <li>Administrators and Technical Managers: everything, including review, issue and amendments.</li>
 * <li>QA Engineers: create reports, edit and submit their own drafts, see every report, record eLORA uploads.</li>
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
		return canTest(user) || ReportStatus.ISSUED_OR_SUPERSEDED.contains(report.status());
	}

	/** Edit, delete and submit a draft or a returned report. */
	static boolean canEdit(SessionUser user, ReportRecord report) {
		return ReportStatus.EDITABLE.contains(report.status())
				&& (canAuthorise(user) || (canTest(user) && report.createdBy() != null && report.createdBy() == user.id()));
	}

	/** Return or authorise a submitted report. */
	static boolean canReview(SessionUser user, ReportRecord report) {
		return report.status() == ReportStatus.SUBMITTED && canAuthorise(user);
	}

	static boolean canAmend(SessionUser user, ReportRecord report) {
		return report.status() == ReportStatus.ISSUED && canAuthorise(user);
	}

	static boolean canRecordElora(SessionUser user, ReportRecord report) {
		return report.status() == ReportStatus.ISSUED && canTest(user);
	}
}
