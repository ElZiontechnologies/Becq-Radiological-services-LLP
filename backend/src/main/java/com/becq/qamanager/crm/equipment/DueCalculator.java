package com.becq.qamanager.crm.equipment;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;

/** The QA due rules. {@link #STATUS_SQL} and {@link #DAYS_LEFT_SQL} are the same rules for queries. */
public final class DueCalculator {

	/** Needs table alias e and the parameters :today and :soon (today + due_soon_days). */
	public static final String STATUS_SQL = """
			CASE WHEN e.status = 'DECOMMISSIONED' THEN 'HIDDEN'
			     WHEN e.next_due_date IS NULL THEN 'NO_QA'
			     WHEN e.next_due_date < :today THEN 'OVERDUE'
			     WHEN e.next_due_date <= :soon THEN 'DUE_SOON'
			     ELSE 'VALID' END""";

	public static final String DAYS_LEFT_SQL = "(e.next_due_date - :today)";

	private DueCalculator() {
	}

	/** Last QA + frequency − 1 day, so the last valid day is the day before the anniversary. */
	public static LocalDate nextDue(LocalDate lastQa, int frequencyMonths) {
		return lastQa == null ? null : lastQa.plusMonths(frequencyMonths).minusDays(1);
	}

	public static String status(LocalDate nextDue, boolean decommissioned, LocalDate today, int dueSoonDays) {
		if (decommissioned) {
			return "HIDDEN";
		}
		if (nextDue == null) {
			return "NO_QA";
		}
		if (nextDue.isBefore(today)) {
			return "OVERDUE";
		}
		return nextDue.isAfter(today.plusDays(dueSoonDays)) ? "VALID" : "DUE_SOON";
	}

	/** Negative when overdue. */
	public static Long daysLeft(LocalDate nextDue, LocalDate today) {
		return nextDue == null ? null : ChronoUnit.DAYS.between(today, nextDue);
	}
}
