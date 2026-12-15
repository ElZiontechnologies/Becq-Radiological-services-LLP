package com.becq.qamanager.accounts;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.client.OutstandingProvider;
import com.becq.qamanager.crm.common.JsonRow;
import com.becq.qamanager.crm.common.Today;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Outstanding with ageing (AC-07), the monthly GST summary for filing (AC-10), and the Client Dashboard's outstanding
 * card through the CRM's OutstandingProvider hook. Only issued invoices count; drafts and cancelled ones never do.
 */
@Service
public class ReportService implements OutstandingProvider {

	private final JdbcClient jdbc;
	private final Today today;

	public ReportService(JdbcClient jdbc, Today today) {
		this.jdbc = jdbc;
		this.today = today;
	}

	/** For the Client Dashboard; the CRM shows it only to ADMIN and ACCOUNTS. */
	@Override
	public Optional<BigDecimal> outstanding(long clientId) {
		// Money owed only, as the Outstanding tab: an invoice in credit holds an advance, not a negative debt.
		return Optional.of(jdbc.sql("SELECT coalesce(sum(GREATEST(" + Books.BALANCE + ", 0)), 0) FROM invoice i"
				+ " WHERE i.client_id = :clientId AND i.status = 'ISSUED'")
			.param("clientId", clientId)
			.query(BigDecimal.class)
			.single());
	}

	/** The numbers on the Accounts tabs: invoices, quotations, and invoices with money still owed. */
	public Map<String, Object> counts(SessionUser user) {
		AccountsAccess.requireView(user);
		return jdbc.sql("""
				SELECT (SELECT count(*) FROM invoice) AS "invoices", (SELECT count(*) FROM quotation) AS "quotations",
				""" + "       (SELECT count(*) FROM invoice i WHERE i.status = 'ISSUED' AND " + Books.BALANCE + " > 0)"
				+ " AS \"outstanding\"")
			.query(JsonRow.MAPPER)
			.single();
	}

	/**
	 * Balance per client, split by how old each invoice is (0-30, 31-60, 61-90, over 90 days from its date), largest
	 * balance first.
	 */
	public Map<String, Object> outstanding(SessionUser user) {
		AccountsAccess.requireView(user);
		List<Map<String, Object>> clients = jdbc.sql("""
				WITH open AS (
				    SELECT i.client_id, i.due_date, CAST(:today AS date) - i.invoice_date AS age,
				""" + "           " + Books.BALANCE + " AS balance\n" + """
				    FROM invoice i WHERE i.status = 'ISSUED')
				SELECT c.id AS "clientId", c.name AS "clientName", c.city AS "clientCity", count(*) AS "invoices",
				       sum(balance) AS "balance",
				       sum(balance) FILTER (WHERE age <= 30) AS "days0to30",
				       sum(balance) FILTER (WHERE age BETWEEN 31 AND 60) AS "days31to60",
				       sum(balance) FILTER (WHERE age BETWEEN 61 AND 90) AS "days61to90",
				       sum(balance) FILTER (WHERE age > 90) AS "over90",
				       sum(balance) FILTER (WHERE due_date < CAST(:today AS date)) AS "overdue",
				       max(age) AS "oldestDays"
				FROM open JOIN client c ON c.id = open.client_id
				WHERE balance > 0
				GROUP BY c.id, c.name, c.city
				ORDER BY sum(balance) DESC, c.name""")
			.param("today", today.date())
			.query(JsonRow.MAPPER)
			.list();
		Map<String, Object> totals = new LinkedHashMap<>();
		for (String key : List.of("balance", "days0to30", "days31to60", "days61to90", "over90", "overdue")) {
			totals.put(key, clients.stream()
				.map(row -> row.get(key) == null ? BigDecimal.ZERO : (BigDecimal) row.get(key))
				.reduce(BigDecimal.ZERO, BigDecimal::add));
		}
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("clients", clients);
		result.put("totals", totals);
		return result;
	}

	/**
	 * Taxable value and CGST, SGST, IGST per month of a financial year ("26-27"), from issued invoices less credit
	 * notes plus debit notes, by their own dates, for the chartered accountant's GST filing.
	 */
	public Map<String, Object> gstSummary(String financialYear, SessionUser user) {
		AccountsAccess.requireView(user);
		int start = Books.financialYearStart(financialYear, today.date());
		String fy = InvoiceMath.financialYear(LocalDate.of(start, 4, 1));
		LocalDate from = LocalDate.of(start, 4, 1);
		LocalDate to = LocalDate.of(start + 1, 3, 31);
		// Credit notes lower the month they are issued in; debit notes raise it.
		List<Map<String, Object>> months = jdbc.sql("""
				WITH docs AS (
				    SELECT invoice_date AS day, 'I' AS kind, 1 AS sign, taxable, cgst, sgst, igst, round_off, total
				    FROM invoice WHERE status = 'ISSUED' AND invoice_date BETWEEN :from AND :to
				    UNION ALL
				    SELECT note_date, left(kind, 1), CASE kind WHEN 'CREDIT' THEN -1 ELSE 1 END, taxable, cgst, sgst, igst,
				           round_off, total
				    FROM invoice_note WHERE status = 'ISSUED' AND note_date BETWEEN :from AND :to)
				SELECT to_char(date_trunc('month', day), 'YYYY-MM') AS "month",
				       count(*) FILTER (WHERE kind = 'I') AS "invoices",
				       count(*) FILTER (WHERE kind = 'C') AS "creditNotes",
				       count(*) FILTER (WHERE kind = 'D') AS "debitNotes",
				       sum(sign * taxable) AS "taxable", sum(sign * cgst) AS "cgst", sum(sign * sgst) AS "sgst",
				       sum(sign * igst) AS "igst", sum(sign * round_off) AS "roundOff", sum(sign * total) AS "total"
				FROM docs
				GROUP BY 1 ORDER BY 1""")
			.param("from", from)
			.param("to", to)
			.query(JsonRow.MAPPER)
			.list();
		Map<String, Object> totals = new LinkedHashMap<>();
		for (String key : List.of("taxable", "cgst", "sgst", "igst", "roundOff", "total")) {
			totals.put(key, months.stream().map(row -> (BigDecimal) row.get(key)).reduce(BigDecimal.ZERO, BigDecimal::add));
		}
		for (String key : List.of("invoices", "creditNotes", "debitNotes")) {
			totals.put(key, months.stream().mapToLong(row -> ((Number) row.get(key)).longValue()).sum());
		}
		// Money of the year's issued invoices, as the Invoices tab shows it: total after notes, paid (with TDS) and pending.
		Map<String, Object> money = jdbc.sql("SELECT coalesce(sum(i.total + " + Books.DEBITS + " - " + Books.CREDITS
				+ "), 0) AS \"total\", coalesce(sum(" + Books.SETTLED + "), 0) AS \"paid\", coalesce(sum(GREATEST(" + Books.BALANCE
				+ ", 0)), 0) AS \"pending\" FROM invoice i WHERE i.status = 'ISSUED' AND i.invoice_date BETWEEN :from AND :to")
			.param("from", from)
			.param("to", to)
			.query(JsonRow.MAPPER)
			.single();
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("financialYear", fy);
		result.put("money", money);
		result.put("current", InvoiceMath.financialYear(today.date()));
		result.put("months", months);
		result.put("totals", totals);
		return result;
	}
}
