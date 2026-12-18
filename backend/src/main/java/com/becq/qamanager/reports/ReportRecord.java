package com.becq.qamanager.reports;

import java.time.Instant;
import java.time.LocalDate;

import com.becq.qamanager.reports.calculation.Modality;
import tools.jackson.databind.JsonNode;

/**
 * A stored report row. {@code evaluation} and {@code issuedSettings} are set once it is issued. {@code equipmentId} is
 * the Equipment Register machine the report is for, when the test was started from it (null otherwise).
 * {@code visitId} is the Scheduler visit the test was started from and {@code visitEngineerId} the engineer that visit
 * is assigned to now (both null for an amendment and for tests started before tests needed a visit; the engineer is
 * also null once the visit is cancelled). {@code visitCancelled}: the visit was cancelled in the Scheduler.
 * {@code submittedBy}: who last submitted it for review. {@code retestOf}: the failed issued report of the same machine
 * this test repeats. {@code withdrawnReason}: set once it is withdrawn. {@code reviewedByName} and
 * {@code reviewedOn}: the technical review it passed since it was last submitted.
 */
record ReportRecord(
		long id,
		String qaNo,
		Modality modality,
		ReportStatus status,
		ReportDetails details,
		JsonNode readings,
		String reviewNote,
		Long amendOf,
		String amendOfUlr,
		String amendReason,
		String ulr,
		Integer version,
		LocalDate issuedOn,
		JsonNode evaluation,
		JsonNode issuedSettings,
		String authorisedByName,
		LocalDate eloraUploadedOn,
		Long createdBy,
		String createdByName,
		Instant createdAt,
		Instant updatedAt,
		int rowVersion,
		Long equipmentId,
		Long visitId,
		Long visitEngineerId,
		boolean visitCancelled,
		Long submittedBy,
		Long retestOf,
		String retestOfUlr,
		String withdrawnReason,
		String withdrawnByName,
		String reviewedByName,
		LocalDate reviewedOn) {

	/** Passed its technical review since it was last submitted. */
	boolean reviewed() {
		return reviewedOn != null;
	}

	boolean isAmendment() {
		return amendOf != null;
	}
}
