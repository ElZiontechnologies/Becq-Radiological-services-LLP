package com.becq.qamanager.reports;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

import com.becq.qamanager.reports.calculation.Evaluation;
import com.becq.qamanager.reports.calculation.Modality;
import tools.jackson.databind.JsonNode;

/**
 * A report as the API returns it.
 *
 * @param evaluation  results: frozen at issue, otherwise calculated from the current readings
 * @param settings    the settings it was issued with, or the current settings while it is not issued
 * @param nextDueDate test date + the QA frequency − 1 day
 * @param actions     what the signed-in user may do with it
 * @param equipmentId the Equipment Register machine it is for, when it was started from one
 * @param visitId     the Scheduler visit it was started from
 * @param retestOf    the failed issued report this test repeats, and {@code retestOfUlr} its ULR
 * @param retests     the tests that repeat this report, when it was issued and failed
 */
public record ReportView(
		long id,
		String qaNo,
		Modality modality,
		String modalityName,
		String equipmentType,
		ReportStatus status,
		String reportType,
		ReportDetails details,
		JsonNode readings,
		Evaluation evaluation,
		String ulr,
		Integer version,
		Long amendOf,
		String amendOfUlr,
		String amendReason,
		String reviewNote,
		LocalDate issuedOn,
		LocalDate nextDueDate,
		String authorisedByName,
		LocalDate eloraUploadedOn,
		String createdByName,
		Instant createdAt,
		Instant updatedAt,
		int rowVersion,
		ReportSettings settings,
		Actions actions,
		Long equipmentId,
		Long visitId,
		Long retestOf,
		String retestOfUlr,
		List<ReportRepository.Retest> retests,
		String withdrawnReason,
		String withdrawnByName,
		String reviewedByName,
		LocalDate reviewedOn) {

	/**
	 * {@code review}: return it; {@code pass}: pass its technical review; {@code authorise}: sign and issue it (neither
	 * by whoever tested or prepared it).
	 */
	public record Actions(boolean edit, boolean withdraw, boolean submit, boolean review, boolean pass, boolean authorise,
			boolean amend, boolean elora) {
	}
}
