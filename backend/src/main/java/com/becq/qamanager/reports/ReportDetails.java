package com.becq.qamanager.reports;

import java.time.LocalDate;
import java.util.List;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Front-page details of a report, typed by the engineer. Any field may be empty while it is a draft. */
public record ReportDetails(
		@Size(max = 64) String requestNo,
		LocalDate requestDate,
		@Size(max = 200) String customerName,
		@Size(max = 1000) String customerAddress,
		@Size(max = 20) String customerGstin,
		@Size(max = 120) String contactName,
		@Size(max = 40) String contactPhone,
		@Size(max = 120) String contactDesignation,
		@Size(max = 200) String contactEmail,
		@Size(max = 120) String make,
		@Size(max = 120) String model,
		@Size(max = 80) String equipmentId,
		@Size(max = 80) String serialNo,
		@Size(max = 20) String maxKvp,
		@Size(max = 20) String maxMas,
		LocalDate testDate,
		@Size(max = 120) String engineerName,
		@Size(max = 120) String engineerDesignation,
		@Size(max = 20) String temperature,
		@Size(max = 20) String humidity,
		@Size(max = 120) String placeOfSupply,
		@Size(max = 40) String workingCondition,
		@Size(max = 2000) String remarks,
		@Size(max = 10) List<@Valid @NotNull Instrument> instruments) {

	public ReportDetails {
		instruments = instruments == null ? List.of() : instruments;
	}

	static ReportDetails empty() {
		return new ReportDetails(null, null, null, null, null, null, null, null, null, null, null, null, null, null,
				null, null, null, null, null, null, null, "Good", null, List.of());
	}

	/**
	 * An instrument used during the test, with its calibration certificate period. {@code instrumentId} is its row in
	 * the instrument register: the name, serial no., make and valid-until date are always the register's.
	 */
	public record Instrument(
			@Size(max = 160) String name,
			@Size(max = 80) String serialNo,
			@Size(max = 120) String make,
			LocalDate calibratedOn,
			LocalDate validUntil,
			Long instrumentId) {
	}
}
