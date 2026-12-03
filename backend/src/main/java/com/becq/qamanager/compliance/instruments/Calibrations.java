package com.becq.qamanager.compliance.instruments;

import java.time.LocalDate;

import com.becq.qamanager.compliance.common.ValidityStatus;

/** Validity of a testing equipment's certificate. */
public final class Calibrations {

	/** CO-15: alerts start 45 days before a certificate ends. */
	public static final int ALERT_DAYS = 45;

	private Calibrations() {
	}

	/** Equipment with no validity date counts as expired. */
	public static ValidityStatus status(LocalDate latestValidUntil, LocalDate today) {
		return latestValidUntil == null ? ValidityStatus.EXPIRED : ValidityStatus.of(latestValidUntil, today, ALERT_DAYS);
	}
}
