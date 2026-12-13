package com.becq.qamanager.dashboard;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import com.becq.qamanager.accounts.InvoiceService;
import com.becq.qamanager.accounts.ReportService;
import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.JsonRow;
import com.becq.qamanager.crm.common.Today;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Dashboard summaries of the existing ledger. Balance and payment classification inputs come from Accounts. */
@Component
class DashboardFinance {

	private final JdbcClient jdbc;
	private final InvoiceService invoices;
	private final ReportService reports;
	private final Today today;

	DashboardFinance(JdbcClient jdbc, InvoiceService invoices, ReportService reports, Today today) {
		this.jdbc = jdbc;
		this.invoices = invoices;
		this.reports = reports;
		this.today = today;
	}

	@SuppressWarnings("unchecked")
	Map<String, Object> current(SessionUser user) {
		Map<String, Object> outstanding = reports.outstanding(user);
		var clients = (List<Map<String, Object>>) outstanding.get("clients");
		var issued = (List<Map<String, Object>>) invoices.list("ISSUED", null, null, user).get("items");
		long issuedCount = count("SELECT count(*) FROM invoice WHERE status = 'ISSUED'");
		boolean complete = issued.size() == issuedCount;
		var unpaid = issued.stream().filter(row -> amount(row, "balance").signum() > 0)
			.sorted(Comparator.comparing(row -> (String) row.get("dueDate"))).toList();
		var oldest = unpaid.stream().collect(Collectors.toMap(row -> row.get("clientId"), row -> row.get("dueDate"),
				(first, next) -> first));
		var balances = clients.stream().limit(8).map(row -> Map.of(
			"clientId", row.get("clientId"), "clientName", row.get("clientName"), "balance", row.get("balance"),
			"invoices", row.get("invoices"), "oldestDue", complete ? oldest.getOrDefault(row.get("clientId"), "") : ""
		)).toList();
		List<Map<String, Object>> quotations = jdbc.sql("""
				SELECT qt.id, qt.quote_no AS "quoteNo", qt.valid_until AS "validUntil",
				       c.name AS "clientName", qt.total, count(*) OVER () AS count
				FROM quotation qt JOIN client c ON c.id = qt.client_id
				WHERE qt.status = 'SENT' AND qt.valid_until >= :today
				ORDER BY qt.valid_until, qt.id LIMIT 6
				""").param("today", today.date()).query(JsonRow.MAPPER).list();
		return Map.ofEntries(
			Map.entry("outstanding", ((Map<?, ?>) outstanding.get("totals")).get("balance")),
			Map.entry("unpaidCount", clients.stream().mapToLong(row -> ((Number) row.get("invoices")).longValue()).sum()),
			Map.entry("balances", balances),
			Map.entry("complete", complete),
			Map.entry("paymentStatus", issued.stream().collect(Collectors.groupingBy(DashboardFinance::paymentStatus, Collectors.counting()))),
			Map.entry("overdueCount", unpaid.stream().filter(row -> "OVERDUE".equals(row.get("paymentStatus"))).count()),
			Map.entry("overdueInvoices", unpaid.stream().filter(row -> "OVERDUE".equals(row.get("paymentStatus")))
				.limit(8).map(DashboardFinance::invoiceSummary).toList()),
			Map.entry("upcomingInvoices", unpaid.stream().filter(row -> !"OVERDUE".equals(row.get("paymentStatus")))
				.limit(6).map(DashboardFinance::invoiceSummary).toList()),
			Map.entry("quotations", quotations),
			Map.entry("payments", jdbc.sql("""
					SELECT rc.receipt_date AS day, rc.amount, i.bill_name AS "clientName",
					       i.id AS "invoiceId", i.invoice_no AS "invoiceNo"
					FROM receipt rc JOIN invoice i ON i.id = rc.invoice_id
					WHERE rc.reversed_at IS NULL
					ORDER BY rc.receipt_date DESC, rc.id DESC LIMIT 6
					""").query(JsonRow.MAPPER).list()));
	}

	List<Map<String, Object>> period(LocalDate from, LocalDate to) {
		return jdbc.sql("""
				SELECT day, kind, sum(amount) AS amount, count(*) AS count
				FROM (
				    SELECT invoice_date AS day, 'invoiced' AS kind, total AS amount
				    FROM invoice WHERE status = 'ISSUED' AND invoice_date BETWEEN :from AND :to
				    UNION ALL
				    SELECT receipt_date, 'collections', amount FROM receipt
				    WHERE receipt_date BETWEEN :from AND :to AND reversed_at IS NULL
				    UNION ALL
				    SELECT expense_date, 'expenses', amount FROM expense WHERE expense_date BETWEEN :from AND :to
				) entries GROUP BY day, kind ORDER BY day, kind
				""").param("from", from).param("to", to).query(JsonRow.MAPPER).list();
	}

	private long count(String sql) {
		return jdbc.sql(sql).query(Long.class).single();
	}

	private static BigDecimal amount(Map<String, Object> row, String key) {
		return (BigDecimal) row.get(key);
	}

	private static String paymentStatus(Map<String, Object> row) {
		if (amount(row, "balance").signum() <= 0) {
			return "PAID";
		}
		return amount(row, "settled").signum() > 0 || amount(row, "advanceIn").signum() > 0 ? "PART_PAID" : "UNPAID";
	}

	private static Map<String, Object> invoiceSummary(Map<String, Object> row) {
		return Map.of("id", row.get("id"), "invoiceNo", row.get("invoiceNo"), "clientName", row.get("clientName"),
			"balance", row.get("balance"), "dueDate", row.get("dueDate"), "overdue", "OVERDUE".equals(row.get("paymentStatus")));
	}
}
