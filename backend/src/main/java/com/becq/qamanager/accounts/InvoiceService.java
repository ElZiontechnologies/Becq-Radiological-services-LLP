package com.becq.qamanager.accounts;

import java.math.BigDecimal;
import java.sql.Types;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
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
 * GST invoices (AC-03, AC-04) and receipts (AC-06), following Swipe's invoice form: a draft has no number; issuing
 * takes the next number of the financial year in the same transaction, so numbers have no gaps or repeats. An issued
 * invoice is never edited or deleted, only cancelled with a reason. The buyer's details are kept as they were on the
 * day of issue. Totals are worked out here, never taken from the page.
 */
@Service
public class InvoiceService {

	static final String INVOICE = "INVOICE";
	static final String RECEIPT = "RECEIPT";
	private static final Set<String> MODES = Set.of("UPI", "BANK_TRANSFER", "CHEQUE", "CASH");
	private static final int MAX_LINES = 50;
	private static final int MAX_ROWS = 500;
	private static final BigDecimal MAX_QUANTITY = BigDecimal.valueOf(9999);
	private static final Map<String, String> SERVICE_LABELS = Map.of("QA_TEST", "QA test", "RADIATION_SURVEY",
			"Radiation survey", "OTHER", "Service");
	private static final Map<String, String> MODALITY_LABELS = Map.of("FIXED_RADIOGRAPHY", "Fixed radiography",
			"MOBILE_PORTABLE_RADIOGRAPHY", "Mobile / portable radiography", "C_ARM", "C-Arm", "CATH_LAB", "Cath lab",
			"MAMMOGRAPHY", "Mammography", "IOPA", "IOPA (intra-oral)", "OPG", "OPG", "CBCT", "CBCT", "BMD", "BMD (DEXA)");

	/** Paid so far, the balance and how the invoice stands, for lists and the invoice page. */
	static final String MONEY_SQL = """
			coalesce((SELECT sum(rc.amount + rc.tds) FROM receipt rc WHERE rc.invoice_id = i.id), 0) AS "settled",
			i.total - coalesce((SELECT sum(rc.amount + rc.tds) FROM receipt rc WHERE rc.invoice_id = i.id), 0) AS "balance"
			""";

	private final JdbcClient jdbc;
	private final SetupService setup;
	private final CrmAudit audit;
	private final Today today;

	public InvoiceService(JdbcClient jdbc, SetupService setup, CrmAudit audit, Today today) {
		this.jdbc = jdbc;
		this.setup = setup;
		this.audit = audit;
		this.today = today;
	}

	/* ---------- Reading ---------- */

	public Map<String, Object> list(String status, Long clientId, String q, SessionUser user) {
		AccountsAccess.requireView(user);
		List<Map<String, Object>> rows = jdbc.sql("""
				SELECT i.id, i.invoice_no AS "invoiceNo", i.status, i.invoice_date AS "invoiceDate", i.due_date AS "dueDate",
				       i.client_id AS "clientId", i.bill_name AS "clientName", c.city AS "clientCity",
				       r.request_no AS "requestNo", i.total,
				""" + MONEY_SQL + """
				FROM invoice i
				JOIN client c ON c.id = i.client_id
				LEFT JOIN service_request r ON r.id = i.request_id
				WHERE (CAST(:status AS text) IS NULL OR i.status = :status)
				  AND (CAST(:clientId AS bigint) IS NULL OR i.client_id = :clientId)
				  AND (CAST(:q AS text) IS NULL OR lower(coalesce(i.invoice_no, '')) LIKE :q OR c.name_norm LIKE :q
				       OR lower(coalesce(r.request_no, '')) LIKE :q)
				ORDER BY (i.status = 'DRAFT') DESC, i.invoice_date DESC, i.id DESC
				LIMIT :limit""")
			.param("status", Checks.text(status, 12, "status", "Status"), Types.VARCHAR)
			.param("clientId", clientId, Types.BIGINT)
			.param("q", Checks.like(q), Types.VARCHAR)
			.param("limit", MAX_ROWS)
			.query(JsonRow.MAPPER)
			.list();
		rows.forEach(this::addPaymentStatus);
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("items", rows);
		result.put("canManage", AccountsAccess.canManage(user));
		return result;
	}

	public Map<String, Object> get(long id, SessionUser user) {
		AccountsAccess.requireView(user);
		Map<String, Object> invoice = jdbc.sql("""
				SELECT i.id, i.invoice_no AS "invoiceNo", i.status, i.client_id AS "clientId", i.request_id AS "requestId",
				       r.request_no AS "requestNo", i.invoice_date AS "invoiceDate", i.due_date AS "dueDate", i.reference,
				       i.bill_name AS "billName", i.bill_address AS "billAddress", i.bill_gstin AS "billGstin",
				       i.bill_state AS "billState", i.bill_state_code AS "billStateCode", i.intra_state AS "intraState",
				       i.gst_rate AS "gstRate", i.taxable, i.cgst, i.sgst, i.igst, i.round_off AS "roundOff", i.total,
				       i.notes, i.terms, i.cancel_reason AS "cancelReason", i.issued_at AS "issuedAt",
				       i.cancelled_at AS "cancelledAt", i.version,
				""" + MONEY_SQL + """
				FROM invoice i
				LEFT JOIN service_request r ON r.id = i.request_id
				WHERE i.id = :id""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(() -> ApiException.notFound("Invoice not found"));
		addPaymentStatus(invoice);
		invoice.put("lines", jdbc.sql("""
				SELECT l.description, l.sac_code AS "sacCode", l.equipment_id AS "equipmentId", l.quantity,
				       l.unit_price AS "unitPrice", l.discount_pct AS "discountPct", l.amount
				FROM invoice_line l WHERE l.invoice_id = :id ORDER BY l.position""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list());
		invoice.put("receipts", jdbc.sql("""
				SELECT rc.id, rc.receipt_date AS "receiptDate", rc.amount, rc.tds, rc.mode, rc.reference, rc.notes,
				       u.full_name AS "by"
				FROM receipt rc LEFT JOIN app_user u ON u.id = rc.created_by
				WHERE rc.invoice_id = :id ORDER BY rc.receipt_date, rc.id""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list());
		invoice.put("company", setup.profile());
		boolean manage = AccountsAccess.canManage(user);
		invoice.put("canEdit", manage && "DRAFT".equals(invoice.get("status")));
		invoice.put("canReceive", manage && "ISSUED".equals(invoice.get("status"))
				&& ((BigDecimal) invoice.get("balance")).signum() > 0);
		invoice.put("canCancel", manage && "ISSUED".equals(invoice.get("status")));
		return invoice;
	}

	/** Completed requests of a client that are not billed yet, for the invoice form. */
	public List<Map<String, Object>> billable(long clientId, SessionUser user) {
		AccountsAccess.requireView(user);
		return jdbc.sql("""
				SELECT r.id, r.request_no AS "requestNo", r.request_date AS "requestDate",
				       (SELECT count(*) FROM service_request_item i WHERE i.request_id = r.id
				        AND i.item_status = 'REPORT_ISSUED') AS "reports"
				FROM service_request r
				WHERE r.client_id = :clientId AND r.status = 'COMPLETED'
				  AND NOT EXISTS (SELECT 1 FROM invoice v WHERE v.request_id = r.id AND v.status <> 'CANCELLED')
				ORDER BY r.request_date DESC, r.id DESC""")
			.param("clientId", clientId)
			.query(JsonRow.MAPPER)
			.list();
	}

	/**
	 * Lines for a completed request: one per machine whose report was issued, described by service and machine. Not
	 * saved; the office enters the prices and saves it.
	 */
	public Map<String, Object> fromRequest(long requestId, SessionUser user) {
		AccountsAccess.requireView(user);
		Map<String, Object> request = jdbc.sql("""
				SELECT r.id, r.request_no AS "requestNo", r.status, r.client_id AS "clientId"
				FROM service_request r WHERE r.id = :id""")
			.param("id", requestId)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(() -> ApiException.notFound("Service request not found"));
		Map<String, Object> profile = setup.profile();
		List<Map<String, Object>> lines = new ArrayList<>();
		jdbc.sql("""
				SELECT i.service_type AS "serviceType", e.id AS "equipmentId", e.modality, e.make, e.model,
				       e.serial_no AS "serialNo"
				FROM service_request_item i JOIN equipment e ON e.id = i.equipment_id
				WHERE i.request_id = :id AND i.item_status = 'REPORT_ISSUED'
				ORDER BY i.id""")
			.param("id", requestId)
			.query(JsonRow.MAPPER)
			.list()
			.forEach(item -> {
				Map<String, Object> line = new LinkedHashMap<>();
				String machine = String.join(" ", Objects.toString(item.get("make"), ""), Objects.toString(item.get("model"), ""))
					.strip();
				line.put("description", SERVICE_LABELS.getOrDefault((String) item.get("serviceType"), "Service") + " of "
						+ MODALITY_LABELS.getOrDefault((String) item.get("modality"), "machine") + " – "
						+ (machine.isEmpty() ? "" : machine + ", ") + "Sl. No. " + item.get("serialNo"));
				line.put("sacCode", profile.get("sacCode"));
				line.put("equipmentId", item.get("equipmentId"));
				line.put("quantity", BigDecimal.ONE);
				// The office types the price agreed with the client.
				line.put("unitPrice", null);
				line.put("discountPct", BigDecimal.ZERO);
				lines.add(line);
			});
		request.put("lines", lines);
		request.put("billable", "COMPLETED".equals(request.get("status")));
		return request;
	}

	/* ---------- Writing ---------- */

	/** A new invoice, as a draft or issued at once. */
	@Transactional
	public Map<String, Object> create(InvoiceForm form, SessionUser user) {
		AccountsAccess.requireManage(user);
		Checked checked = check(form, null);
		long id = jdbc.sql("""
				INSERT INTO invoice (status, client_id, request_id, invoice_date, due_date, reference, bill_name,
				                     bill_address, bill_gstin, bill_state, bill_state_code, intra_state, gst_rate, notes,
				                     terms, created_by)
				VALUES ('DRAFT', :clientId, :requestId, :date, :due, :reference, '', NULL, NULL, '', '00', TRUE, 0, :notes,
				        :terms, :userId)
				RETURNING id""")
			.param("clientId", checked.clientId())
			.param("requestId", checked.requestId(), Types.BIGINT)
			.param("date", checked.date())
			.param("due", checked.due())
			.param("reference", checked.reference(), Types.VARCHAR)
			.param("notes", checked.notes(), Types.VARCHAR)
			.param("terms", checked.terms(), Types.VARCHAR)
			.param("userId", user.id())
			.query(Long.class)
			.single();
		return write(id, checked, form, user, "CREATE");
	}

	/** Changes a draft, and issues it when asked. An issued invoice can't be changed. */
	@Transactional
	public Map<String, Object> update(long id, InvoiceForm form, SessionUser user) {
		AccountsAccess.requireManage(user);
		lockDraft(id, form.version());
		Checked checked = check(form, id);
		jdbc.sql("""
				UPDATE invoice SET client_id = :clientId, request_id = :requestId, invoice_date = :date, due_date = :due,
				    reference = :reference, notes = :notes, terms = :terms, version = version + 1, updated_at = now()
				WHERE id = :id""")
			.param("clientId", checked.clientId())
			.param("requestId", checked.requestId(), Types.BIGINT)
			.param("date", checked.date())
			.param("due", checked.due())
			.param("reference", checked.reference(), Types.VARCHAR)
			.param("notes", checked.notes(), Types.VARCHAR)
			.param("terms", checked.terms(), Types.VARCHAR)
			.param("id", id)
			.update();
		jdbc.sql("DELETE FROM invoice_line WHERE invoice_id = :id").param("id", id).update();
		return write(id, checked, form, user, "UPDATE");
	}

	/** A draft was never a document: it can be thrown away. */
	@Transactional
	public void deleteDraft(long id, Integer version, SessionUser user) {
		AccountsAccess.requireManage(user);
		lockDraft(id, version);
		jdbc.sql("DELETE FROM invoice WHERE id = :id").param("id", id).update();
		audit.record(user, "DELETE", INVOICE, id, Map.of("status", "DRAFT"));
	}

	/** An issued invoice is never deleted or edited, only cancelled with a reason; its number stays used. */
	@Transactional
	public Map<String, Object> cancel(long id, Integer version, String rawReason, SessionUser user) {
		AccountsAccess.requireManage(user);
		Map<String, Object> row = lock(id);
		requireVersion(row, version);
		if (!"ISSUED".equals(row.get("status"))) {
			throw ApiException.conflict(null, "DRAFT".equals(row.get("status"))
					? "A draft has no number; delete it instead" : "This invoice is already cancelled");
		}
		String reason = Checks.reason(rawReason, 10, 500);
		jdbc.sql("""
				UPDATE invoice SET status = 'CANCELLED', cancel_reason = :reason, cancelled_at = now(),
				    version = version + 1, updated_at = now()
				WHERE id = :id""")
			.param("reason", reason)
			.param("id", id)
			.update();
		audit.record(user, "CANCEL", INVOICE, id, Map.of("invoiceNo", row.get("invoice_no"), "reason", reason));
		return Map.of("id", id, "invoiceNo", row.get("invoice_no"));
	}

	/** AC-06. amount + TDS can't be more than the balance. */
	@Transactional
	public Map<String, Object> receive(long invoiceId, ReceiptForm form, SessionUser user) {
		AccountsAccess.requireManage(user);
		Map<String, Object> row = lock(invoiceId);
		if (!"ISSUED".equals(row.get("status"))) {
			throw ApiException.conflict(null, "Money can be received only against an issued invoice");
		}
		long receiptId = addReceipt(invoiceId, (LocalDate) row.get("invoice_date"), form, user);
		return Map.of("id", receiptId, "invoiceId", invoiceId);
	}

	/* ---------- Rules ---------- */

	private record Checked(long clientId, Long requestId, LocalDate date, LocalDate due, String reference, String notes,
			String terms, List<InvoiceForm.Line> lines, boolean issue) {
	}

	private Checked check(InvoiceForm form, Long invoiceId) {
		if (form.clientId() == null) {
			throw ApiException.invalid("clientId", "Choose a client");
		}
		Boolean active = jdbc.sql("SELECT active FROM client WHERE id = :id")
			.param("id", form.clientId())
			.query(Boolean.class)
			.optional()
			.orElseThrow(() -> ApiException.invalid("clientId", "Client not found"));
		if (!active) {
			throw ApiException.invalid("clientId", "This client is inactive");
		}
		LocalDate date = Checks.date(form.invoiceDate(), "invoiceDate", "Invoice date");
		if (date == null) {
			throw ApiException.invalid("invoiceDate", "Invoice date is required");
		}
		if (date.isAfter(today.date())) {
			throw ApiException.invalid("invoiceDate", "Invoice date can't be in the future");
		}
		int days = ((Number) setup.profile().get("paymentDays")).intValue();
		LocalDate due = form.dueDate() == null ? date.plusDays(days) : Checks.date(form.dueDate(), "dueDate", "Due date");
		if (due.isBefore(date)) {
			throw ApiException.invalid("dueDate", "Due date can't be before the invoice date");
		}
		if (form.requestId() != null) {
			Map<String, Object> request = jdbc.sql("""
					SELECT r.client_id AS "clientId", r.status,
					       (SELECT v.invoice_no FROM invoice v WHERE v.request_id = r.id AND v.status <> 'CANCELLED'
					        AND v.id <> coalesce(CAST(:invoiceId AS bigint), 0) LIMIT 1) AS "billedOn",
					       EXISTS (SELECT 1 FROM invoice v WHERE v.request_id = r.id AND v.status <> 'CANCELLED'
					        AND v.id <> coalesce(CAST(:invoiceId AS bigint), 0)) AS "billed"
					FROM service_request r WHERE r.id = :id""")
				.param("id", form.requestId())
				.param("invoiceId", invoiceId, Types.BIGINT)
				.query(JsonRow.MAPPER)
				.optional()
				.orElseThrow(() -> ApiException.invalid("requestId", "Service request not found"));
			if (((Number) request.get("clientId")).longValue() != form.clientId()) {
				throw ApiException.invalid("requestId", "This request belongs to another client");
			}
			if (!"COMPLETED".equals(request.get("status"))) {
				throw ApiException.invalid("requestId", "Only a completed request can be billed");
			}
			if (Boolean.TRUE.equals(request.get("billed"))) {
				throw ApiException.conflict("requestId", "This request is already billed"
						+ (request.get("billedOn") == null ? " on a draft" : " on " + request.get("billedOn")));
			}
		}
		List<InvoiceForm.Line> lines = form.lines() == null ? List.of() : form.lines();
		if (lines.isEmpty()) {
			throw ApiException.invalid("lines", "Add at least one item");
		}
		if (lines.size() > MAX_LINES) {
			throw ApiException.invalid("lines", "An invoice can have at most " + MAX_LINES + " items");
		}
		String defaultSac = (String) setup.profile().get("sacCode");
		List<InvoiceForm.Line> clean = new ArrayList<>();
		for (int n = 0; n < lines.size(); n++) {
			InvoiceForm.Line line = lines.get(n);
			String at = "Item " + (n + 1) + ": ";
			if (line == null) {
				throw ApiException.invalid("lines", at + "is empty");
			}
			String description = Checks.text(line.description(), 300, "lines", at + "description");
			if (description == null) {
				throw ApiException.invalid("lines", at + "description is required");
			}
			String sac = Checks.text(line.sacCode(), 8, "lines", at + "SAC code");
			if (sac != null && !sac.matches("[0-9]{4,8}")) {
				throw ApiException.invalid("lines", at + "SAC code has 4 to 8 digits");
			}
			BigDecimal qty = line.quantity() == null ? BigDecimal.ONE : line.quantity();
			if (qty.signum() <= 0 || qty.compareTo(MAX_QUANTITY) > 0 || qty.scale() > 2) {
				throw ApiException.invalid("lines", at + "quantity must be between 0.01 and 9999");
			}
			if (line.unitPrice() == null || line.unitPrice().signum() < 0 || line.unitPrice().scale() > 2) {
				throw ApiException.invalid("lines", at + "enter a price in rupees, at most 2 decimals");
			}
			BigDecimal discount = line.discountPct() == null ? BigDecimal.ZERO : line.discountPct();
			if (discount.signum() < 0 || discount.compareTo(BigDecimal.valueOf(100)) > 0 || discount.scale() > 2) {
				throw ApiException.invalid("lines", at + "discount must be between 0 and 100%");
			}
			if (line.equipmentId() != null) {
				boolean ours = jdbc.sql("SELECT EXISTS (SELECT 1 FROM equipment WHERE id = :id AND client_id = :clientId)")
					.param("id", line.equipmentId())
					.param("clientId", form.clientId())
					.query(Boolean.class)
					.single();
				if (!ours) {
					throw ApiException.invalid("lines", at + "the machine belongs to another client");
				}
			}
			clean.add(new InvoiceForm.Line(description, sac == null ? defaultSac : sac, line.equipmentId(), qty,
					line.unitPrice(), discount));
		}
		return new Checked(form.clientId(), form.requestId(), date, due,
				Checks.text(form.reference(), 120, "reference", "Reference"), Checks.text(form.notes(), 2000, "notes", "Notes"),
				Checks.text(form.terms(), 2000, "terms", "Terms"), clean, Boolean.TRUE.equals(form.issue()));
	}

	/** Lines, the buyer as of today, GST and totals; then the number and the payment when issuing. */
	private Map<String, Object> write(long id, Checked checked, InvoiceForm form, SessionUser user, String action) {
		Map<String, Object> profile = setup.profile();
		Map<String, Object> client = jdbc.sql("""
				SELECT name, address, city, district, state, state_code AS "stateCode", pin, gstin
				FROM client WHERE id = :id""")
			.param("id", checked.clientId())
			.query(JsonRow.MAPPER)
			.single();
		String stateCode = (String) client.get("stateCode");
		if (stateCode == null || stateCode.isBlank()) {
			throw ApiException.invalid("clientId", "Set the client's state in Client Dashboard first; GST depends on it");
		}
		boolean intra = stateCode.equals(profile.get("companyStateCode"));
		BigDecimal rate = (BigDecimal) profile.get("gstRate");
		List<InvoiceMath.Line> math = new ArrayList<>();
		for (int n = 0; n < checked.lines().size(); n++) {
			InvoiceForm.Line line = checked.lines().get(n);
			InvoiceMath.Line m = new InvoiceMath.Line(line.quantity(), line.unitPrice(), line.discountPct());
			math.add(m);
			jdbc.sql("""
					INSERT INTO invoice_line (invoice_id, position, description, sac_code, equipment_id, quantity,
					                          unit_price, discount_pct, amount)
					VALUES (:id, :position, :description, :sac, :equipmentId, :qty, :price, :discount, :amount)""")
				.param("id", id)
				.param("position", n + 1)
				.param("description", line.description())
				.param("sac", line.sacCode())
				.param("equipmentId", line.equipmentId(), Types.BIGINT)
				.param("qty", line.quantity())
				.param("price", line.unitPrice())
				.param("discount", line.discountPct())
				.param("amount", InvoiceMath.amount(m))
				.update();
		}
		InvoiceMath.Totals totals = InvoiceMath.totals(math, rate, intra);
		jdbc.sql("""
				UPDATE invoice SET bill_name = :name, bill_address = :address, bill_gstin = :gstin, bill_state = :state,
				    bill_state_code = :stateCode, intra_state = :intra, gst_rate = :rate, taxable = :taxable, cgst = :cgst,
				    sgst = :sgst, igst = :igst, round_off = :roundOff, total = :total
				WHERE id = :id""")
			.param("name", client.get("name"))
			.param("address", address(client), Types.VARCHAR)
			.param("gstin", client.get("gstin"), Types.VARCHAR)
			.param("state", Objects.toString(client.get("state"), ""))
			.param("stateCode", stateCode)
			.param("intra", intra)
			.param("rate", rate)
			.param("taxable", totals.taxable())
			.param("cgst", totals.cgst())
			.param("sgst", totals.sgst())
			.param("igst", totals.igst())
			.param("roundOff", totals.roundOff())
			.param("total", totals.total())
			.param("id", id)
			.update();
		String number = null;
		if (checked.issue()) {
			if (totals.total().signum() <= 0) {
				throw ApiException.invalid("lines", "An invoice must be for more than ₹0");
			}
			number = nextNumber((String) profile.get("invoicePrefix"), checked.date());
			jdbc.sql("UPDATE invoice SET status = 'ISSUED', invoice_no = :no, issued_at = now() WHERE id = :id")
				.param("no", number)
				.param("id", id)
				.update();
			if (form.payment() != null) {
				try {
					addReceipt(id, checked.date(), form.payment(), user);
				}
				catch (ApiException ex) {
					// The form shows payment problems in its payment section, not beside the invoice's own fields.
					throw ApiException.invalid("payment", ex.getMessage());
				}
			}
		}
		else if (form.payment() != null) {
			throw ApiException.invalid("payment", "Save the invoice (not as a draft) to record a payment");
		}
		Map<String, Object> details = new LinkedHashMap<>();
		details.put("status", checked.issue() ? "ISSUED" : "DRAFT");
		details.put("total", totals.total().toPlainString());
		if (number != null) {
			details.put("invoiceNo", number);
		}
		audit.record(user, action, INVOICE, id, details);
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("id", id);
		result.put("invoiceNo", number);
		result.put("total", totals.total());
		return result;
	}

	/**
	 * The next number of the invoice date's financial year. The row stays locked until the transaction ends, so two
	 * invoices issued at once get different numbers and a failed save leaves no gap.
	 */
	private String nextNumber(String prefix, LocalDate date) {
		int number = jdbc.sql("""
				INSERT INTO accounts_number (series, financial_year, next_number) VALUES (:series, :fy, 2)
				ON CONFLICT (series, financial_year) DO UPDATE SET next_number = accounts_number.next_number + 1
				RETURNING next_number - 1""")
			.param("series", INVOICE)
			.param("fy", InvoiceMath.financialYear(date))
			.query(Integer.class)
			.single();
		return InvoiceMath.invoiceNumber(prefix, date, number);
	}

	private long addReceipt(long invoiceId, LocalDate invoiceDate, ReceiptForm form, SessionUser user) {
		LocalDate date = form.receiptDate() == null ? today.date()
				: Checks.date(form.receiptDate(), "receiptDate", "Receipt date");
		if (date.isAfter(today.date())) {
			throw ApiException.invalid("receiptDate", "Receipt date can't be in the future");
		}
		if (date.isBefore(invoiceDate)) {
			throw ApiException.invalid("receiptDate", "Receipt date can't be before the invoice date");
		}
		BigDecimal amount = form.amount() == null ? BigDecimal.ZERO : form.amount();
		BigDecimal tds = form.tds() == null ? BigDecimal.ZERO : form.tds();
		if (amount.signum() < 0 || amount.scale() > 2) {
			throw ApiException.invalid("amount", "Enter the amount received in rupees");
		}
		if (tds.signum() < 0 || tds.scale() > 2) {
			throw ApiException.invalid("tds", "Enter the TDS in rupees");
		}
		if (amount.add(tds).signum() <= 0) {
			throw ApiException.invalid("amount", "Enter the amount received");
		}
		String mode = Checks.oneOf(MODES, form.mode(), "mode", "Payment mode");
		String reference = Checks.text(form.reference(), 120, "reference", "Reference");
		if (reference == null && !"CASH".equals(mode)) {
			throw ApiException.invalid("reference", "Enter the UTR, transaction or cheque number");
		}
		BigDecimal balance = jdbc.sql("SELECT i.total - coalesce((SELECT sum(amount + tds) FROM receipt WHERE invoice_id = i.id), 0) FROM invoice i WHERE i.id = :id")
			.param("id", invoiceId)
			.query(BigDecimal.class)
			.single();
		if (amount.add(tds).compareTo(balance) > 0) {
			throw ApiException.invalid("amount", "Amount + TDS (₹" + amount.add(tds).toPlainString()
					+ ") is more than the balance ₹" + balance.toPlainString());
		}
		long id = jdbc.sql("""
				INSERT INTO receipt (invoice_id, receipt_date, amount, tds, mode, reference, notes, created_by)
				VALUES (:invoiceId, :date, :amount, :tds, :mode, :reference, :notes, :userId)
				RETURNING id""")
			.param("invoiceId", invoiceId)
			.param("date", date)
			.param("amount", amount)
			.param("tds", tds)
			.param("mode", mode)
			.param("reference", reference, Types.VARCHAR)
			.param("notes", Checks.text(form.notes(), 500, "notes", "Notes"), Types.VARCHAR)
			.param("userId", user.id())
			.query(Long.class)
			.single();
		audit.record(user, "CREATE", RECEIPT, id,
				Map.of("invoiceId", invoiceId, "amount", amount.toPlainString(), "tds", tds.toPlainString()));
		return id;
	}

	/** Paid, part paid, overdue or unpaid; drafts and cancelled invoices keep their own status. */
	private void addPaymentStatus(Map<String, Object> row) {
		String status = (String) row.get("status");
		BigDecimal settled = (BigDecimal) row.get("settled");
		BigDecimal balance = (BigDecimal) row.get("balance");
		String payment;
		if (!"ISSUED".equals(status)) {
			payment = status;
		}
		else if (balance.signum() <= 0) {
			payment = "PAID";
		}
		else if (LocalDate.parse((String) row.get("dueDate")).isBefore(today.date())) {
			payment = "OVERDUE";
		}
		else {
			payment = settled.signum() > 0 ? "PART_PAID" : "UNPAID";
		}
		row.put("paymentStatus", payment);
	}

	private static String address(Map<String, Object> client) {
		List<String> parts = new ArrayList<>();
		for (String key : List.of("address", "city", "district")) {
			Object value = client.get(key);
			if (value != null && !value.toString().isBlank() && !parts.contains(value.toString().strip())) {
				parts.add(value.toString().strip());
			}
		}
		String state = Objects.toString(client.get("state"), "").strip();
		String pin = Objects.toString(client.get("pin"), "").strip();
		String last = (state + (pin.isEmpty() ? "" : " - " + pin)).strip();
		if (!last.isEmpty()) {
			parts.add(last);
		}
		return parts.isEmpty() ? null : String.join(", ", parts);
	}

	private Map<String, Object> lock(long id) {
		return jdbc.sql("SELECT status, version, invoice_no, invoice_date FROM invoice WHERE id = :id FOR UPDATE")
			.param("id", id)
			.query((rs, n) -> {
				Map<String, Object> row = new LinkedHashMap<>();
				row.put("status", rs.getString("status"));
				row.put("version", rs.getInt("version"));
				row.put("invoice_no", rs.getString("invoice_no"));
				row.put("invoice_date", rs.getObject("invoice_date", LocalDate.class));
				return row;
			})
			.optional()
			.orElseThrow(() -> ApiException.notFound("Invoice not found"));
	}

	private void lockDraft(long id, Integer version) {
		Map<String, Object> row = lock(id);
		requireVersion(row, version);
		if (!"DRAFT".equals(row.get("status"))) {
			throw ApiException.conflict(null, "An issued invoice can't be changed. Cancel it and make a new one");
		}
	}

	private static void requireVersion(Map<String, Object> row, Integer version) {
		if (version == null || version != (int) row.get("version")) {
			throw ApiException.conflict(null, "Someone else changed this invoice. Open it again to see the change");
		}
	}
}
