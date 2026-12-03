package com.becq.qamanager.compliance.instruments;

import java.time.LocalDate;
import java.util.List;

import com.becq.qamanager.compliance.common.ValidityStatus;

import org.springframework.format.annotation.DateTimeFormat;

/** What the instrument API sends and receives. */
public final class InstrumentRecords {

	private InstrumentRecords() {
	}

	public record Instrument(long id, String name, String instrumentType, String make, String model, String serialNo,
			String rangeText, String remarks, boolean active, LocalDate calibratedOn, LocalDate validUntil,
			ValidityStatus status, Long daysLeft) {
	}

	public record Calibration(long id, String lab, String certificateNo, LocalDate calibratedOn, LocalDate validUntil,
			Long fileId, String fileName, boolean active) {
	}

	public record Check(long id, LocalDate checkedOn, String checkedBy, String result, String remarks, Long fileId,
			String fileName) {
	}

	public record Usage(long id, LocalDate testDate, String requestNo, String clientName, String ulrNo) {
	}

	public record Detail(Instrument instrument, List<Calibration> calibrations, List<Check> checks, List<Usage> usage) {
	}

	public record InstrumentForm(String name, String instrumentType, String make, String model, String serialNo,
			String rangeText, String remarks) {
	}

	public record CalibrationForm(String lab, String certificateNo,
			@DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate calibratedOn,
			@DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate validUntil) {
	}

	public record CheckForm(@DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate checkedOn, String checkedBy,
			String result, String remarks) {
	}
}
