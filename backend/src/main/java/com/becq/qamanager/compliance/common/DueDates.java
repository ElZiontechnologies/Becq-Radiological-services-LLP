package com.becq.qamanager.compliance.common;

import java.time.LocalDate;
import java.util.Objects;

/** Validity dates as BECQ writes them on its reports: start date + N months − 1 day. */
public final class DueDates {

	private DueDates() {
	}

	/** Example: QA on 2026-09-25 with 24 months is due on 2028-09-24. */
	public static LocalDate next(LocalDate from, int months) {
		Objects.requireNonNull(from, "from");
		if (months < 1) {
			throw new IllegalArgumentException("months must be at least 1");
		}
		return from.plusMonths(months).minusDays(1);
	}
}
