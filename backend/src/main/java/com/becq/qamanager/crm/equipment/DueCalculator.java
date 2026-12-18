package com.becq.qamanager.crm.equipment;

import java.time.LocalDate;
import java.util.Locale;
import java.util.OptionalInt;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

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

	private static final Pattern FREQUENCY = Pattern.compile("^\\s*(\\d{1,3})\\s*(years?|yrs?|months?|mos?)\\s*$",
			Pattern.CASE_INSENSITIVE);

	private DueCalculator() {
	}

	/**
	 * The months in a QA frequency written as on the SRF: "24 Months", "2 Years". Empty when it is not written like
	 * that or is not between 1 and 60 months, the range Settings allows.
	 */
	public static OptionalInt monthsOf(String text) {
		Matcher m = text == null ? null : FREQUENCY.matcher(text);
		if (m == null || !m.matches()) {
			return OptionalInt.empty();
		}
		int count;
		try {
			count = Integer.parseInt(m.group(1));
		}
		catch (NumberFormatException ex) {
			return OptionalInt.empty();
		}
		int months = count * (m.group(2).toLowerCase(Locale.ROOT).startsWith("y") ? 12 : 1);
		return months >= 1 && months <= 60 ? OptionalInt.of(months) : OptionalInt.empty();
	}

	/** Last QA + frequency − 1 day, so the last valid day is the day before the anniversary. */
	public static LocalDate nextDue(LocalDate lastQa, int frequencyMonths) {
		return lastQa == null ? null : lastQa.plusMonths(frequencyMonths).minusDays(1);
	}
}
