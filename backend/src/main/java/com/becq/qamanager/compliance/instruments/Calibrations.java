package com.becq.qamanager.compliance.instruments;

import java.time.LocalDate;

import com.becq.qamanager.compliance.common.ValidityStatus;

/** Rules for calibration validity. */
public final class Calibrations {

	/** CO-15: alerts start 45 days before a calibration ends. */
	public static final int ALERT_DAYS = 45;

	private Calibrations() {
	}

	/** As on BECQ's reports: calibrated on + 2 years - 1 day (21.06.2025 to 20.06.2027). */
	public static LocalDate defaultValidUntil(LocalDate calibratedOn) {
		return calibratedOn.plusYears(2).minusDays(1);
	}

	/** An instrument with no calibration counts as expired. */
	public static ValidityStatus status(LocalDate latestValidUntil, LocalDate today) {
		return latestValidUntil == null ? ValidityStatus.EXPIRED : ValidityStatus.of(latestValidUntil, today, ALERT_DAYS);
	}
}
