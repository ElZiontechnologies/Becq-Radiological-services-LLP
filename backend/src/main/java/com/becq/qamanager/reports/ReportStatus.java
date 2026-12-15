package com.becq.qamanager.reports;

import java.util.Set;

public enum ReportStatus {
	DRAFT, SUBMITTED,
	/** Sent back to the engineer for correction. */
	RETURNED,
	/** Authorised, given a ULR and locked. */
	ISSUED,
	/** Replaced by an issued amendment. */
	SUPERSEDED,
	/** Will not be issued. Kept, with its number and the reason, instead of being deleted. */
	WITHDRAWN;

	public static final Set<ReportStatus> EDITABLE = Set.of(DRAFT, RETURNED);
	public static final Set<ReportStatus> ISSUED_OR_SUPERSEDED = Set.of(ISSUED, SUPERSEDED);
}
