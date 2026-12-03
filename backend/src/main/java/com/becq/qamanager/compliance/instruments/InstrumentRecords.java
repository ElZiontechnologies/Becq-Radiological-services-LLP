package com.becq.qamanager.compliance.instruments;

import java.time.LocalDate;

import com.becq.qamanager.compliance.common.ValidityStatus;

import org.springframework.format.annotation.DateTimeFormat;

/** What the testing equipment API sends and receives. */
public final class InstrumentRecords {

	private InstrumentRecords() {
	}

	public record Instrument(long id, String name, String instrumentType, String make, String model, String serialNo,
			String rangeText, String remarks, boolean active, LocalDate validUntil, Long fileId, String fileName,
			ValidityStatus status, Long daysLeft) {
	}

	public record InstrumentForm(String name, String instrumentType, String make, String model, String serialNo,
			String rangeText, String remarks, @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate validUntil) {
	}
}
