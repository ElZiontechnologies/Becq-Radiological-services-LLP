package com.becq.qamanager.accounts;

import java.math.BigDecimal;
import java.sql.Types;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;
import com.becq.qamanager.crm.common.CrmAudit;
import com.becq.qamanager.crm.common.JsonRow;
import com.becq.qamanager.crm.common.Today;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Expenses (AC-09): travel, calibration, consumables and other spending, linked to a service request where it was
 * spent for one. Not a tax document, so an expense can be corrected or deleted; every change is in the audit log.
 */
@Service
public class ExpenseService {

	/** One expense as the form sends it. */
	public record ExpenseForm(LocalDate expenseDate, String category, String description, BigDecimal amount,
			String paidTo, String mode, String reference, Long requestId) {
	}

	static final Set<String> CATEGORIES = Set.of("TRAVEL", "CALIBRATION", "CONSUMABLES", "OTHER");
	private static final Set<String> MODES = Set.of("UPI", "BANK_TRANSFER", "CHEQUE", "CASH", "CARD");
	private static final String EXPENSE = "EXPENSE";

	private final JdbcClient jdbc;
	private final CrmAudit audit;
	private final Today today;

	public ExpenseService(JdbcClient jdbc, CrmAudit audit, Today today) {
		this.jdbc = jdbc;
		this.audit = audit;
		this.today = today;
	}

	/** Expenses of a month (YYYY-MM, this month when empty), newest first, with totals per category. */
	public Map<String, Object> list(String month, String category, SessionUser user) {
		AccountsAccess.requireView(user);
		String chosen = month == null || month.isBlank() ? today.date().toString().substring(0, 7) : month.strip();
		if (!chosen.matches("[0-9]{4}-(0[1-9]|1[0-2])")) {
			throw ApiException.invalid("month", "Choose a month like 2026-12");
		}
		LocalDate from = LocalDate.parse(chosen + "-01");
		LocalDate to = from.plusMonths(1).minusDays(1);
		String cat = Checks.text(category, 20, "category", "Category");
		List<Map<String, Object>> rows = jdbc.sql("""
				SELECT e.id, e.expense_date AS "expenseDate", e.category, e.description, e.amount, e.paid_to AS "paidTo",
				       e.mode, e.reference, e.request_id AS "requestId", r.request_no AS "requestNo", u.full_name AS "by"
				FROM expense e
				LEFT JOIN service_request r ON r.id = e.request_id
				LEFT JOIN app_user u ON u.id = e.created_by
				WHERE e.expense_date BETWEEN :from AND :to AND (CAST(:category AS text) IS NULL OR e.category = :category)
				ORDER BY e.expense_date DESC, e.id DESC""")
			.param("from", from)
			.param("to", to)
			.param("category", cat, Types.VARCHAR)
			.query(JsonRow.MAPPER)
			.list();
		Map<String, Object> byCategory = new LinkedHashMap<>();
		for (String c : List.of("TRAVEL", "CALIBRATION", "CONSUMABLES", "OTHER")) {
			byCategory.put(c, rows.stream().filter(r -> c.equals(r.get("category"))).map(r -> (BigDecimal) r.get("amount"))
				.reduce(BigDecimal.ZERO, BigDecimal::add));
		}
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("month", chosen);
		result.put("items", rows);
		result.put("byCategory", byCategory);
		result.put("total", rows.stream().map(r -> (BigDecimal) r.get("amount")).reduce(BigDecimal.ZERO, BigDecimal::add));
		result.put("canManage", AccountsAccess.canManage(user));
		return result;
	}

	@Transactional
	public Map<String, Object> save(Long id, ExpenseForm form, SessionUser user) {
		AccountsAccess.requireManage(user);
		LocalDate date = form.expenseDate() == null ? today.date()
				: Checks.date(form.expenseDate(), "expenseDate", "Expense date");
		if (date.isAfter(today.date())) {
			throw ApiException.invalid("expenseDate", "Expense date can't be in the future");
		}
		String category = Checks.oneOf(CATEGORIES, form.category(), "category", "Category");
		String description = Checks.required(form.description(), 300, "description", "Description");
		if (form.amount() == null || form.amount().signum() <= 0 || form.amount().scale() > 2) {
			throw ApiException.invalid("amount", "Enter the amount in rupees, at most 2 decimals");
		}
		Books.requireSensible(form.amount(), "amount", "Amount");
		String mode = Checks.oneOf(MODES, form.mode(), "mode", "Payment mode");
		if (form.requestId() != null) {
			boolean exists = jdbc.sql("SELECT EXISTS (SELECT 1 FROM service_request WHERE id = :id)")
				.param("id", form.requestId())
				.query(Boolean.class)
				.single();
			if (!exists) {
				throw ApiException.invalid("requestId", "Service request not found");
			}
		}
		String paidTo = Checks.text(form.paidTo(), 160, "paidTo", "Paid to");
		String reference = Checks.text(form.reference(), 120, "reference", "Reference");
		if (id == null) {
			long created = jdbc.sql("""
					INSERT INTO expense (expense_date, category, description, amount, paid_to, mode, reference, request_id,
					                     created_by)
					VALUES (:date, :category, :description, :amount, :paidTo, :mode, :reference, :requestId, :userId)
					RETURNING id""")
				.param("date", date)
				.param("category", category)
				.param("description", description)
				.param("amount", form.amount())
				.param("paidTo", paidTo, Types.VARCHAR)
				.param("mode", mode)
				.param("reference", reference, Types.VARCHAR)
				.param("requestId", form.requestId(), Types.BIGINT)
				.param("userId", user.id())
				.query(Long.class)
				.single();
			audit.record(user, "CREATE", EXPENSE, created, Map.of("amount", form.amount().toPlainString(), "category", category));
			return Map.of("id", created);
		}
		int changed = jdbc.sql("""
				UPDATE expense SET expense_date = :date, category = :category, description = :description, amount = :amount,
				    paid_to = :paidTo, mode = :mode, reference = :reference, request_id = :requestId, updated_at = now()
				WHERE id = :id""")
			.param("date", date)
			.param("category", category)
			.param("description", description)
			.param("amount", form.amount())
			.param("paidTo", paidTo, Types.VARCHAR)
			.param("mode", mode)
			.param("reference", reference, Types.VARCHAR)
			.param("requestId", form.requestId(), Types.BIGINT)
			.param("id", id)
			.update();
		if (changed == 0) {
			throw ApiException.notFound("Expense not found");
		}
		audit.record(user, "UPDATE", EXPENSE, id, Map.of("amount", form.amount().toPlainString(), "category", category));
		return Map.of("id", id);
	}

	@Transactional
	public void delete(long id, SessionUser user) {
		AccountsAccess.requireManage(user);
		Map<String, Object> row = jdbc.sql("SELECT amount, description FROM expense WHERE id = :id")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(() -> ApiException.notFound("Expense not found"));
		jdbc.sql("DELETE FROM expense WHERE id = :id").param("id", id).update();
		audit.record(user, "DELETE", EXPENSE, id, Map.of("amount", row.get("amount").toString(), "description",
				row.get("description")));
	}
}
