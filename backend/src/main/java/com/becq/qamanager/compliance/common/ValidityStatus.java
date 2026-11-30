package com.becq.qamanager.compliance.common;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;

/** Valid / expiring soon / expired, used for authorisations, calibrations and documents. */
public enum ValidityStatus {

	VALID, EXPIRING, EXPIRED;

	/** EXPIRING when validUntil is within alertDays from today (inclusive). The last valid day is still valid. */
	public static ValidityStatus of(LocalDate validUntil, LocalDate today, int alertDays) {
		if (validUntil.isBefore(today)) {
			return EXPIRED;
		}
		return ChronoUnit.DAYS.between(today, validUntil) <= alertDays ? EXPIRING : VALID;
	}
}
