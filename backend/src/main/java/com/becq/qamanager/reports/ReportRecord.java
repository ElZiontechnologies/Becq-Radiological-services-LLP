package com.becq.qamanager.reports;

import java.time.Instant;
import java.time.LocalDate;

import com.becq.qamanager.reports.calculation.Modality;
import tools.jackson.databind.JsonNode;

/**
 * A stored report row. {@code evaluation} and {@code issuedSettings} are set once it is issued. {@code equipmentId} is
 * the Equipment Register machine the report is for, when the test was started from it (null otherwise).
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
		Long equipmentId) {

	boolean isAmendment() {
		return amendOf != null;
	}
}
