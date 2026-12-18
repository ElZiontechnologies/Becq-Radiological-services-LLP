package com.becq.qamanager.crm.equipment;

import java.time.LocalDate;

import com.becq.qamanager.crm.common.SharedSql;

/** The QA due rules: the due date is computed here when it changes, the status by the database on every read. */
public final class DueCalculator {

	/** Needs table alias e and the parameters :today and :soon (today + due_soon_days). Ends with a comma. */
	public static final String COLUMNS_SQL = """
			CASE WHEN e.status = 'DECOMMISSIONED' THEN 'HIDDEN'
			     WHEN
			""" + SharedSql.FAILED + """
			     THEN 'FAILED'
			     WHEN e.next_due_date IS NULL THEN 'NO_QA'
			     WHEN e.next_due_date < :today THEN 'OVERDUE'
			     WHEN e.next_due_date <= :soon THEN 'DUE_SOON'
			     ELSE 'VALID' END AS "dueStatus",
			(e.next_due_date - CAST(:today AS date)) AS "daysLeft",
			""";

	private DueCalculator() {
	}

	/** Last QA + frequency − 1 day, so the last valid day is the day before the anniversary. */
	public static LocalDate nextDue(LocalDate lastQa, int frequencyMonths) {
		return lastQa == null ? null : lastQa.plusMonths(frequencyMonths).minusDays(1);
	}
}
