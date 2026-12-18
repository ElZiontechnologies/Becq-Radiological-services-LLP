package com.becq.qamanager.accounts;

import java.math.BigDecimal;
import java.sql.Types;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.client.IndianStates;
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
	/** The numbering of invoices made without GST: INVA/26-27/0001, counted apart from the INV/ ones. */
	static final String INVOICE_NO_GST = "INVOICE_NO_GST";
	private static final String GST_PREFIX = "INV";
	private static final String NO_GST_PREFIX = "INVA";
	static final String RECEIPT = "RECEIPT";
	static final String ADVANCE = "ADVANCE_ADJUSTMENT";
	/** Receipt numbers: RCT/26-27/0001, per financial year of the receipt date (AC-19). */
	private static final String RECEIPT_PREFIX = "RCT";
	private static final Set<String> MODES = Set.of("UPI", "BANK_TRANSFER", "CHEQUE", "CASH");
	private static final int MAX_ROWS = 500;
	/** The most invoices one receipt can be spread over. */
	private static final int MAX_PARTS = 50;
	private static final Map<String, String> SERVICE_LABELS = Map.of("QA_TEST", "QA test", "RADIATION_SURVEY",
			"Radiation survey", "OTHER", "Service");
	private static final Map<String, String> MODALITY_LABELS = Map.of("FIXED_RADIOGRAPHY", "Fixed radiography",
			"MOBILE_PORTABLE_RADIOGRAPHY", "Mobile / portable radiography", "C_ARM", "C-Arm", "CATH_LAB", "Cath lab",
			"MAMMOGRAPHY", "Mammography", "IOPA", "IOPA (intra-oral)", "OPG", "OPG", "CBCT", "CBCT", "BMD", "BMD (DEXA)");

	/** Paid so far, the balance and how the invoice stands, for lists and the invoice page. */
	static final String MONEY_SQL = "  " + Books.SETTLED + " AS \"settled\", " + Books.CREDITS + " AS \"credits\", "
			+ Books.DEBITS + " AS \"debits\", " + Books.ADVANCE_IN + " AS \"advanceIn\", " + Books.BALANCE + " AS \"balance\"\n";


	/**
	 * A client's other issued invoices still owing, oldest first: what one payment can be spread over. 49, so with the
	 * invoice itself a payment has at most the 50 parts receiving accepts.
	 */
	private static final String OPEN_INVOICES = "SELECT i.id, i.invoice_no AS \"invoiceNo\", i.invoice_date AS \"invoiceDate\", "
			+ Books.BALANCE + " AS balance FROM invoice i WHERE i.client_id = :client AND i.id <> :id AND i.status = 'ISSUED' AND "
			+ Books.BALANCE + " > 0 ORDER BY i.invoice_date, i.id LIMIT " + (MAX_PARTS - 1);

	private final JdbcClient jdbc;
	private final SetupService setup;
	private final Books books;
	private final CrmAudit audit;
	private final Today today;

	public InvoiceService(JdbcClient jdbc, SetupService setup, Books books, CrmAudit audit, Today today) {
		this.jdbc = jdbc;
		this.setup = setup;
		this.books = books;
		this.audit = audit;
		this.today = today;
	}

	/* ---------- Reading ---------- */

	public Map<String, Object> list(String status, Long clientId, String q, SessionUser user) {
		AccountsAccess.requireView(user);
		List<Map<String, Object>> rows = jdbc.sql("""
				SELECT i.id, i.invoice_no AS "invoiceNo", i.status, i.invoice_date AS "invoiceDate", i.due_date AS "dueDate",
				       i.client_id AS "clientId", i.bill_name AS "clientName", c.city AS "clientCity",
				       r.request_no AS "requestNo", i.total, coalesce(i.bill_phone, c.phone) AS "clientPhone",
				       i.created_at AS "createdAt",
				       (SELECT rc.mode FROM receipt rc WHERE rc.invoice_id = i.id AND rc.reversed_at IS NULL ORDER BY rc.receipt_date DESC, rc.id DESC
				        LIMIT 1) AS "mode",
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
				       i.bill_phone AS "billPhone", i.bill_email AS "billEmail",
				       i.bill_state AS "billState", i.bill_state_code AS "billStateCode", i.intra_state AS "intraState",
				       i.gst_rate AS "gstRate", i.with_gst AS "withGst", i.no_gst_reason AS "noGstReason", i.taxable, i.cgst, i.sgst, i.igst, i.round_off AS "roundOff", i.total,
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
				SELECT rc.id, rc.receipt_no AS "receiptNo", rc.receipt_date AS "receiptDate", rc.amount, rc.tds, rc.mode, rc.reference, rc.notes,
				       rc.reversed_at AS "reversedAt", rc.reverse_reason AS "reverseReason", ru.full_name AS "reversedBy",
				       u.full_name AS "by", (SELECT string_agg(o.invoice_no, ', ' ORDER BY o.invoice_no)
				                            FROM receipt s JOIN invoice o ON o.id = s.invoice_id
				                            WHERE s.receipt_no = rc.receipt_no AND s.id <> rc.id) AS "alsoOn"
				FROM receipt rc LEFT JOIN app_user u ON u.id = rc.created_by
				LEFT JOIN app_user ru ON ru.id = rc.reversed_by
				WHERE rc.invoice_id = :id ORDER BY rc.receipt_date, rc.id""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list());
		invoice.put("adjustments", jdbc.sql("""
				SELECT n.id, n.note_no AS "noteNo", n.kind, n.status, n.note_date AS "noteDate", n.reason, n.taxable,
				       n.total, n.cancel_reason AS "cancelReason"
				FROM invoice_note n WHERE n.invoice_id = :id ORDER BY n.note_date, n.id""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list());
		invoice.put("advances", jdbc.sql("""
				SELECT a.id, a.adjust_date AS "adjustDate", a.amount,
				       CASE WHEN a.to_invoice_id = :id THEN 'IN' ELSE 'OUT' END AS "direction",
				       o.id AS "otherInvoiceId", o.invoice_no AS "otherInvoiceNo",
				       a.reversed_at AS "reversedAt", a.reverse_reason AS "reverseReason", ru.full_name AS "reversedBy",
				       u.full_name AS "by"
				FROM advance_adjustment a
				JOIN invoice o ON o.id = CASE WHEN a.to_invoice_id = :id THEN a.from_invoice_id ELSE a.to_invoice_id END
				LEFT JOIN app_user u ON u.id = a.created_by
				LEFT JOIN app_user ru ON ru.id = a.reversed_by
				WHERE a.to_invoice_id = :id OR a.from_invoice_id = :id
				ORDER BY a.adjust_date, a.id""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list());
		BigDecimal balance = (BigDecimal) invoice.get("balance");
		boolean issued = "ISSUED".equals(invoice.get("status"));
		// In credit: the advance this invoice holds. Owing: what the client's other invoices hold, ready to adjust.
		invoice.put("advance", issued && balance.signum() < 0 ? balance.negate() : BigDecimal.ZERO);
		BigDecimal available = issued && balance.signum() > 0
				? advanceAvailable(((Number) invoice.get("clientId")).longValue()) : BigDecimal.ZERO;
		invoice.put("advanceAvailable", available);
		invoice.put("company", setup.profile());
		boolean manage = AccountsAccess.canManage(user);
		invoice.put("canReverse", manage);
		invoice.put("canAdjustAdvance", manage && available.signum() > 0);
		invoice.put("canEdit", manage && "DRAFT".equals(invoice.get("status")));
		boolean receive = manage && issued && balance.signum() > 0;
		invoice.put("canReceive", receive);
		// The client's other invoices still owing, which one payment can also be spread over.
		invoice.put("openInvoices", receive ? jdbc.sql(OPEN_INVOICES)
			.param("client", invoice.get("clientId"))
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list() : List.of());
		invoice.put("canCancel", manage && "ISSUED".equals(invoice.get("status")));
		return invoice;
	}

	/** Every receipt, newest first, with the invoice it was received against (the Receipts tab). */
	public List<Map<String, Object>> receipts(SessionUser user) {
		AccountsAccess.requireView(user);
		return jdbc.sql("""
				SELECT rc.id, rc.receipt_no AS "receiptNo", rc.receipt_date AS "receiptDate", rc.amount, rc.tds, rc.mode, rc.reference, rc.notes,
				       rc.reversed_at AS "reversedAt", rc.reverse_reason AS "reverseReason", ru.full_name AS "reversedBy",
				       i.id AS "invoiceId", i.invoice_no AS "invoiceNo", i.bill_name AS "clientName", u.full_name AS "by"
				FROM receipt rc
				JOIN invoice i ON i.id = rc.invoice_id
				LEFT JOIN app_user u ON u.id = rc.created_by
				LEFT JOIN app_user ru ON ru.id = rc.reversed_by
				ORDER BY rc.receipt_date DESC, rc.id DESC
				LIMIT 500""")
			.query(JsonRow.MAPPER)
			.list();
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
				// The office types the SAC code on the invoice.
				line.put("sacCode", null);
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
				                     terms, with_gst, no_gst_reason, created_by)
				VALUES ('DRAFT', :clientId, :requestId, :date, :due, :reference, '', NULL, NULL, '', '00', TRUE, 0, :notes,
				        :terms, :withGst, :noGstReason, :userId)
				RETURNING id""")
			.param("clientId", checked.clientId())
			.param("requestId", checked.requestId(), Types.BIGINT)
			.param("date", checked.date())
			.param("due", checked.due())
			.param("reference", checked.reference(), Types.VARCHAR)
			.param("notes", checked.notes(), Types.VARCHAR)
			.param("terms", checked.terms(), Types.VARCHAR)
			.param("withGst", checked.withGst())
			.param("noGstReason", checked.noGstReason(), Types.VARCHAR)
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
				    reference = :reference, notes = :notes, terms = :terms, with_gst = :withGst, no_gst_reason = :noGstReason, version = version + 1, updated_at = now()
				WHERE id = :id""")
			.param("clientId", checked.clientId())
			.param("requestId", checked.requestId(), Types.BIGINT)
			.param("date", checked.date())
			.param("due", checked.due())
			.param("reference", checked.reference(), Types.VARCHAR)
			.param("notes", checked.notes(), Types.VARCHAR)
			.param("terms", checked.terms(), Types.VARCHAR)
			.param("withGst", checked.withGst())
			.param("noGstReason", checked.noGstReason(), Types.VARCHAR)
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
		boolean notes = jdbc.sql("SELECT EXISTS (SELECT 1 FROM invoice_note WHERE invoice_id = :id AND status = 'ISSUED')")
			.param("id", id)
			.query(Boolean.class)
			.single();
		if (notes) {
			throw ApiException.conflict(null, "This invoice has credit or debit notes. Cancel them first");
		}
		// AC-23: money received stays in the books. A paid or part-paid invoice is cancelled only once its receipts are reversed.
		List<String> received = jdbc.sql("""
				SELECT receipt_no FROM receipt WHERE invoice_id = :id AND reversed_at IS NULL ORDER BY receipt_date, id""")
			.param("id", id)
			.query(String.class)
			.list();
		if (!received.isEmpty()) {
			throw ApiException.conflict(null, "Money is received on this invoice (" + String.join(", ", received)
					+ "). Reverse " + (received.size() == 1 ? "that receipt" : "those receipts") + " first");
		}
		List<String> adjusted = jdbc.sql("""
				SELECT DISTINCT o.invoice_no FROM advance_adjustment a
				JOIN invoice o ON o.id = CASE WHEN a.to_invoice_id = :id THEN a.from_invoice_id ELSE a.to_invoice_id END
				WHERE (a.to_invoice_id = :id OR a.from_invoice_id = :id) AND a.reversed_at IS NULL
				ORDER BY o.invoice_no""")
			.param("id", id)
			.query(String.class)
			.list();
		if (!adjusted.isEmpty()) {
			throw ApiException.conflict(null, "An advance is adjusted between this invoice and " + String.join(", ", adjusted)
					+ ". Reverse that adjustment first");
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
		Map<String, Object> receipt = addReceipt(invoiceId, (LocalDate) row.get("invoice_date"), form, user);
		return Map.of("id", receipt.get("id"), "receiptNo", receipt.get("receiptNo"), "invoiceId", invoiceId);
	}

	/* ---------- Rules ---------- */

	private record Checked(long clientId, Long requestId, LocalDate date, LocalDate due, String reference, String notes,
			String terms, List<InvoiceForm.Line> lines, boolean issue, boolean withGst, String clientGstin, String noGstReason) {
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
		boolean withGst = !Boolean.FALSE.equals(form.withGst());
		String gstin = null;
		if (withGst) {
			gstin = Checks.text(form.clientGstin(), 15, "clientGstin", "Client GSTIN");
			if (gstin == null) {
				gstin = jdbc.sql("SELECT gstin FROM client WHERE id = :id").param("id", form.clientId())
					.query(String.class).optional().orElse(null);
			}
			if (gstin == null || gstin.isBlank()) {
				throw ApiException.invalid("clientGstin", "Enter the client's GSTIN for an invoice with GST");
			}
			gstin = gstin.strip().toUpperCase(Locale.ROOT);
			if (!SetupService.GSTIN.matcher(gstin).matches()) {
				throw ApiException.invalid("clientGstin", "GSTIN must be 15 characters like 33AABCB1234F1Z5");
			}
			if (IndianStates.nameOf(gstin.substring(0, 2)).isEmpty()) {
				throw ApiException.invalid("clientGstin", "The GSTIN's first two digits must be a state code, like 33 for Tamil Nadu");
			}
		}
		// AC-25: an invoice without GST says why. A draft may wait for it; issuing needs it.
		String noGstReason = null;
		if (!withGst) {
			noGstReason = Checks.text(form.noGstReason(), 500, "noGstReason", "Reason for no GST");
			if (Boolean.TRUE.equals(form.issue()) && (noGstReason == null || noGstReason.length() < 10)) {
				throw ApiException.invalid("noGstReason", "Write why this invoice has no GST, at least 10 characters");
			}
		}
		// The SAC code is typed on the invoice itself; with GST every item needs one.
		List<InvoiceForm.Line> clean = books.cleanLines(form.lines(), form.clientId(), null, "invoice", withGst);
		return new Checked(form.clientId(), form.requestId(), date, due,
				Checks.text(form.reference(), 120, "reference", "Reference"), Checks.text(form.notes(), 2000, "notes", "Notes"),
				Checks.text(form.terms(), 2000, "terms", "Terms"), clean, Boolean.TRUE.equals(form.issue()), withGst, gstin,
				noGstReason);
	}

	/** Lines, the buyer as of today, GST and totals; then the number and the payment when issuing. */
	private Map<String, Object> write(long id, Checked checked, InvoiceForm form, SessionUser user, String action) {
		Map<String, Object> profile = setup.profile();
		Map<String, Object> client = jdbc.sql("""
				SELECT name, address, city, district, state, state_code AS "stateCode", pin, gstin, phone, email
				FROM client WHERE id = :id""")
			.param("id", checked.clientId())
			.query(JsonRow.MAPPER)
			.single();
		String stateCode = (String) client.get("stateCode");
		String stateName = Objects.toString(client.get("state"), "");
		if (checked.withGst()) {
			// With GST the GSTIN on the invoice decides: its first two digits are the client's state, which is also the
			// place of supply. Same state as BECQ → CGST + SGST; another state → IGST.
			stateCode = checked.clientGstin().substring(0, 2);
			stateName = IndianStates.nameOf(stateCode).orElse(stateName);
		}
		if (stateCode == null || stateCode.isBlank()) {
			stateCode = "00";
		}
		// Without GST there is no tax at all.
		boolean intra = !checked.withGst() || stateCode.equals(profile.get("companyStateCode"));
		BigDecimal rate = checked.withGst() ? Books.gstRate(form.gstRate(), (BigDecimal) profile.get("gstRate")) : BigDecimal.ZERO;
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
				.param("sac", line.sacCode() == null ? "" : line.sacCode())
				.param("equipmentId", line.equipmentId(), Types.BIGINT)
				.param("qty", line.quantity())
				.param("price", line.unitPrice())
				.param("discount", line.discountPct())
				.param("amount", InvoiceMath.amount(m))
				.update();
		}
		InvoiceMath.Totals totals = InvoiceMath.totals(math, rate, intra);
		jdbc.sql("""
				UPDATE invoice SET bill_name = :name, bill_address = :address, bill_gstin = :gstin, bill_phone = :phone,
				    bill_email = :email, bill_state = :state,
				    bill_state_code = :stateCode, intra_state = :intra, gst_rate = :rate, taxable = :taxable, cgst = :cgst,
				    sgst = :sgst, igst = :igst, round_off = :roundOff, total = :total
				WHERE id = :id""")
			.param("name", client.get("name"))
			.param("phone", client.get("phone"), Types.VARCHAR)
			.param("email", client.get("email"), Types.VARCHAR)
			.param("address", address(client), Types.VARCHAR)
			.param("gstin", checked.clientGstin(), Types.VARCHAR)
			.param("state", stateName)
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
			number = checked.withGst() ? books.nextNumber(INVOICE, GST_PREFIX, checked.date())
					: books.nextNumber(INVOICE_NO_GST, NO_GST_PREFIX, checked.date());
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

	private Map<String, Object> addReceipt(long invoiceId, LocalDate invoiceDate, ReceiptForm form, SessionUser user) {
		var part = new SplitReceiptForm.Part(invoiceId, form.amount(), form.tds());
		return record(new SplitReceiptForm(form.receiptDate(), form.mode(), form.reference(), form.notes(), List.of(part)),
				false, user);
	}

	/**
	 * FR-AC-04: one payment spread over several issued invoices of one client. It takes one receipt number; each invoice
	 * gets its own row under it, and its part (amount + TDS) can't be more than that invoice's balance.
	 */
	@Transactional
	public Map<String, Object> receiveSplit(SplitReceiptForm form, SessionUser user) {
		AccountsAccess.requireManage(user);
		return record(form, true, user);
	}

	/**
	 * Records a receipt over one or more invoices. The invoices are locked in id order, so two receipts over the same
	 * invoices wait for each other instead of deadlocking. With split, a part's errors name its invoice's fields
	 * (amount-12, tds-12).
	 */
	private Map<String, Object> record(SplitReceiptForm form, boolean split, SessionUser user) {
		List<SplitReceiptForm.Part> parts = form.parts() == null ? List.of() : form.parts();
		if (parts.isEmpty() || parts.size() > MAX_PARTS) {
			throw ApiException.invalid("parts", "Choose the invoices this payment is for");
		}
		if (parts.stream().anyMatch(part -> part == null || part.invoiceId() == null)
				|| parts.stream().map(SplitReceiptForm.Part::invoiceId).distinct().count() < parts.size()) {
			throw ApiException.invalid("parts", "Each invoice can appear once in a payment");
		}
		LocalDate date = form.receiptDate() == null ? today.date()
				: Checks.date(form.receiptDate(), "receiptDate", "Receipt date");
		if (date.isAfter(today.date())) {
			throw ApiException.invalid("receiptDate", "Receipt date can't be in the future");
		}
		String mode = Checks.oneOf(MODES, form.mode(), "mode", "Payment mode");
		String reference = Checks.text(form.reference(), 120, "reference", "Reference");
		if (reference == null && !"CASH".equals(mode)) {
			throw ApiException.invalid("reference", "Enter the UTR, transaction or cheque number");
		}
		String notes = Checks.text(form.notes(), 500, "notes", "Notes");
		Long clientId = null;
		for (var part : parts.stream().sorted(Comparator.comparing(SplitReceiptForm.Part::invoiceId)).toList()) {
			Map<String, Object> row = lock(part.invoiceId());
			if (split && !"ISSUED".equals(row.get("status"))) {
				throw ApiException.conflict(null, "Money can be received only against an issued invoice");
			}
			if (date.isBefore((LocalDate) row.get("invoice_date"))) {
				throw ApiException.invalid("receiptDate", split ? "Receipt date can't be before the date of " + row.get("invoice_no")
						: "Receipt date can't be before the invoice date");
			}
			long client = jdbc.sql("SELECT client_id FROM invoice WHERE id = :id").param("id", part.invoiceId())
				.query(Long.class).single();
			if (clientId != null && clientId != client) {
				throw ApiException.invalid("parts", "One payment can only be for invoices of the same client");
			}
			clientId = client;
		}
		if (reference != null) {
			refuseRepeatedReference(parts.getFirst().invoiceId(), mode, reference);
		}
		List<BigDecimal[]> amounts = new ArrayList<>();
		for (var part : parts) {
			String suffix = split ? "-" + part.invoiceId() : "";
			BigDecimal amount = part.amount() == null ? BigDecimal.ZERO : part.amount();
			BigDecimal tds = part.tds() == null ? BigDecimal.ZERO : part.tds();
			if (amount.signum() < 0 || amount.scale() > 2) {
				throw ApiException.invalid("amount" + suffix, "Enter the amount received in rupees");
			}
			if (tds.signum() < 0 || tds.scale() > 2) {
				throw ApiException.invalid("tds" + suffix, "Enter the TDS in rupees");
			}
			Books.requireSensible(amount, "amount" + suffix, "Amount");
			Books.requireSensible(tds, "tds" + suffix, "TDS");
			if (amount.add(tds).signum() <= 0) {
				throw ApiException.invalid("amount" + suffix, "Enter the amount received");
			}
			BigDecimal balance = jdbc.sql("SELECT " + Books.BALANCE + " FROM invoice i WHERE i.id = :id")
				.param("id", part.invoiceId())
				.query(BigDecimal.class)
				.single();
			if (amount.add(tds).compareTo(balance) > 0) {
				throw ApiException.invalid("amount" + suffix, "Amount + TDS (₹" + amount.add(tds).toPlainString()
						+ ") is more than the balance ₹" + balance.toPlainString());
			}
			amounts.add(new BigDecimal[] { amount, tds });
		}
		String number = books.nextNumber(RECEIPT, RECEIPT_PREFIX, date);
		long firstId = 0;
		for (int i = 0; i < parts.size(); i++) {
			long invoiceId = parts.get(i).invoiceId();
			BigDecimal amount = amounts.get(i)[0];
			BigDecimal tds = amounts.get(i)[1];
			long id = jdbc.sql("""
					INSERT INTO receipt (receipt_no, invoice_id, receipt_date, amount, tds, mode, reference, notes, created_by)
					VALUES (:no, :invoiceId, :date, :amount, :tds, :mode, :reference, :notes, :userId)
					RETURNING id""")
				.param("no", number)
				.param("invoiceId", invoiceId)
				.param("date", date)
				.param("amount", amount)
				.param("tds", tds)
				.param("mode", mode)
				.param("reference", reference, Types.VARCHAR)
				.param("notes", notes, Types.VARCHAR)
				.param("userId", user.id())
				.query(Long.class)
				.single();
			if (i == 0) {
				firstId = id;
			}
			audit.record(user, "CREATE", RECEIPT, id,
					Map.of("receiptNo", number, "invoiceId", invoiceId, "amount", amount.toPlainString(), "tds", tds.toPlainString()));
		}
		return Map.of("id", firstId, "receiptNo", number);
	}

	/**
	 * A receipt recorded by mistake (wrong invoice, wrong amount, a cheque that bounced) is reversed with a reason. It keeps
	 * its number and stays listed as reversed, but no longer counts as money received, so the invoice's balance comes back.
	 * Its UTR can then be recorded again, on the right invoice.
	 */
	@Transactional
	public Map<String, Object> reverseReceipt(long id, String rawReason, SessionUser user) {
		AccountsAccess.requireManage(user);
		Map<String, Object> receipt = jdbc.sql("""
				SELECT rc.receipt_no AS "receiptNo", rc.invoice_id AS "invoiceId"
				FROM receipt rc WHERE rc.id = :id""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(() -> ApiException.notFound("Receipt not found"));
		String number = (String) receipt.get("receiptNo");
		long invoiceId = ((Number) receipt.get("invoiceId")).longValue();
		// A receipt spread over several invoices is one payment: all its parts are reversed together. The invoices
		// first, in id order as receiving does, then the receipt rows: no balance can change underneath.
		List<Long> invoiceIds = jdbc.sql("SELECT invoice_id FROM receipt WHERE receipt_no = :no ORDER BY invoice_id")
			.param("no", number)
			.query(Long.class)
			.list();
		invoiceIds.forEach(this::lock);
		List<Map<String, Object>> rows = jdbc.sql("""
				SELECT id, invoice_id AS "invoiceId", reversed_at IS NOT NULL AS reversed
				FROM receipt WHERE receipt_no = :no ORDER BY id FOR UPDATE""")
			.param("no", number)
			.query(JsonRow.MAPPER)
			.list();
		if (rows.stream().anyMatch(row -> Boolean.TRUE.equals(row.get("reversed")))) {
			throw ApiException.conflict(null, "This receipt is already reversed");
		}
		String reason = Checks.reason(rawReason, 10, 500);
		jdbc.sql("UPDATE receipt SET reversed_at = now(), reversed_by = :userId, reverse_reason = :reason WHERE receipt_no = :no")
			.param("userId", user.id())
			.param("reason", reason)
			.param("no", number)
			.update();
		for (var row : rows) {
			long rowInvoice = ((Number) row.get("invoiceId")).longValue();
			books.requireMovedAdvanceStillHeld(rowInvoice, "reversing this receipt");
			audit.record(user, "REVERSE", RECEIPT, ((Number) row.get("id")).longValue(),
					Map.of("receiptNo", number, "invoiceId", rowInvoice, "reason", reason));
		}
		return Map.of("id", id, "receiptNo", number, "invoiceId", invoiceId);
	}

	/**
	 * AC-21: the client's advance (what their invoices in credit hold) is adjusted onto this invoice, up to its balance.
	 * It is taken from the oldest invoice in credit first, one adjustment per invoice it comes from.
	 */
	@Transactional
	public Map<String, Object> adjustAdvance(long invoiceId, BigDecimal rawAmount, SessionUser user) {
		AccountsAccess.requireManage(user);
		Long clientId = jdbc.sql("SELECT client_id FROM invoice WHERE id = :id")
			.param("id", invoiceId)
			.query(Long.class)
			.optional()
			.orElseThrow(() -> ApiException.notFound("Invoice not found"));
		// Every issued invoice of the client, in one order, so two adjustments at once wait for each other.
		jdbc.sql("SELECT id FROM invoice WHERE client_id = :clientId ORDER BY id FOR UPDATE")
			.param("clientId", clientId)
			.query(Long.class)
			.list();
		Map<String, Object> target = jdbc.sql("SELECT i.status, i.invoice_no AS \"invoiceNo\", " + Books.BALANCE
				+ " AS \"balance\" FROM invoice i WHERE i.id = :id")
			.param("id", invoiceId)
			.query(JsonRow.MAPPER)
			.single();
		if (!"ISSUED".equals(target.get("status"))) {
			throw ApiException.conflict(null, "An advance can be adjusted only on an issued invoice");
		}
		BigDecimal balance = (BigDecimal) target.get("balance");
		if (rawAmount == null || rawAmount.signum() <= 0 || rawAmount.scale() > 2) {
			throw ApiException.invalid("amount", "Enter the amount to adjust in rupees");
		}
		if (rawAmount.compareTo(balance) > 0) {
			throw ApiException.invalid("amount", "₹" + rawAmount.toPlainString() + " is more than the balance ₹"
					+ balance.max(BigDecimal.ZERO).toPlainString());
		}
		BigDecimal available = advanceAvailable(clientId);
		if (rawAmount.compareTo(available) > 0) {
			throw ApiException.invalid("amount", "₹" + rawAmount.toPlainString() + " is more than the client's advance ₹"
					+ available.toPlainString());
		}
		List<Map<String, Object>> sources = jdbc.sql("SELECT i.id, -(" + Books.BALANCE + ") AS \"credit\" FROM invoice i"
				+ " WHERE i.client_id = :clientId AND i.status = 'ISSUED' AND " + Books.BALANCE + " < 0"
				+ " ORDER BY i.invoice_date, i.id")
			.param("clientId", clientId)
			.query(JsonRow.MAPPER)
			.list();
		BigDecimal left = rawAmount;
		List<Long> ids = new ArrayList<>();
		for (Map<String, Object> source : sources) {
			if (left.signum() == 0) {
				break;
			}
			BigDecimal take = left.min((BigDecimal) source.get("credit"));
			long fromId = ((Number) source.get("id")).longValue();
			long id = jdbc.sql("""
					INSERT INTO advance_adjustment (client_id, from_invoice_id, to_invoice_id, adjust_date, amount, created_by)
					VALUES (:clientId, :fromId, :toId, :date, :amount, :userId) RETURNING id""")
				.param("clientId", clientId)
				.param("fromId", fromId)
				.param("toId", invoiceId)
				.param("date", today.date())
				.param("amount", take)
				.param("userId", user.id())
				.query(Long.class)
				.single();
			audit.record(user, "CREATE", ADVANCE, id,
					Map.of("fromInvoiceId", fromId, "toInvoiceId", invoiceId, "amount", take.toPlainString()));
			ids.add(id);
			left = left.subtract(take);
		}
		return Map.of("ids", ids, "invoiceId", invoiceId, "amount", rawAmount);
	}

	/** An adjustment made by mistake is reversed with a reason: the advance goes back to the invoice it came from. */
	@Transactional
	public Map<String, Object> reverseAdvance(long id, String rawReason, SessionUser user) {
		AccountsAccess.requireManage(user);
		Long clientId = jdbc.sql("SELECT client_id FROM advance_adjustment WHERE id = :id")
			.param("id", id)
			.query(Long.class)
			.optional()
			.orElseThrow(() -> ApiException.notFound("Adjustment not found"));
		jdbc.sql("SELECT id FROM invoice WHERE client_id = :clientId ORDER BY id FOR UPDATE")
			.param("clientId", clientId)
			.query(Long.class)
			.list();
		boolean reversed = jdbc.sql("SELECT reversed_at IS NOT NULL FROM advance_adjustment WHERE id = :id FOR UPDATE")
			.param("id", id)
			.query(Boolean.class)
			.single();
		if (reversed) {
			throw ApiException.conflict(null, "This adjustment is already reversed");
		}
		String reason = Checks.reason(rawReason, 10, 500);
		jdbc.sql("UPDATE advance_adjustment SET reversed_at = now(), reversed_by = :userId, reverse_reason = :reason WHERE id = :id")
			.param("userId", user.id())
			.param("reason", reason)
			.param("id", id)
			.update();
		audit.record(user, "REVERSE", ADVANCE, id, Map.of("reason", reason));
		return Map.of("id", id);
	}

	/** The client's advance: what their issued invoices in credit hold. */
	private BigDecimal advanceAvailable(long clientId) {
		return jdbc.sql("SELECT coalesce(sum(-(" + Books.BALANCE + ")), 0) FROM invoice i"
				+ " WHERE i.client_id = :clientId AND i.status = 'ISSUED' AND " + Books.BALANCE + " < 0")
			.param("clientId", clientId)
			.query(BigDecimal.class)
			.single();
	}

	/**
	 * AC-17: one payment is recorded once. A UTR or transaction number is unique across all receipts; a cheque number only
	 * for the same client, as two banks can print the same number. Case and spaces are ignored. The lock on the number
	 * makes a second receipt with it wait for the first one's transaction, so two saves at once can't both pass.
	 */
	private void refuseRepeatedReference(long invoiceId, String mode, String reference) {
		String key = reference.replaceAll("\\s+", "").toUpperCase(Locale.ROOT);
		jdbc.sql("SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext('receipt-reference:' || :key))) AS locked")
			.param("key", key)
			.query(Integer.class)
			.single();
		boolean cheque = "CHEQUE".equals(mode);
		boolean cash = "CASH".equals(mode);
		// A UTR is unique everywhere; a cheque or cash voucher number only within one client.
		jdbc.sql("""
				SELECT rc.receipt_no AS "receiptNo", i.invoice_no AS "invoiceNo"
				FROM receipt rc JOIN invoice i ON i.id = rc.invoice_id
				WHERE rc.reversed_at IS NULL
				  AND upper(regexp_replace(rc.reference, '\\s', '', 'g')) = :key
				  AND (rc.mode = 'CHEQUE') = :cheque AND (rc.mode = 'CASH') = :cash
				  AND (NOT (:cheque OR :cash) OR i.client_id = (SELECT client_id FROM invoice WHERE id = :invoiceId))
				ORDER BY rc.id LIMIT 1""")
			.param("key", key)
			.param("cheque", cheque)
			.param("cash", cash)
			.param("invoiceId", invoiceId)
			.query(JsonRow.MAPPER)
			.optional()
			.ifPresent(found -> {
				throw ApiException.invalid("reference", (cheque ? "This cheque number" : cash ? "This cash reference" : "This UTR")
						+ " is already recorded on " + found.get("receiptNo") + " (" + found.get("invoiceNo") + ")");
			});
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
			BigDecimal advanceIn = (BigDecimal) row.get("advanceIn");
			payment = settled.signum() > 0 || (advanceIn != null && advanceIn.signum() > 0) ? "PART_PAID" : "UNPAID";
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
