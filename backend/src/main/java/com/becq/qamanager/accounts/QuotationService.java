package com.becq.qamanager.accounts;

import java.math.BigDecimal;
import java.sql.Types;
import java.time.LocalDate;
import java.util.ArrayList;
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
 * Quotations (AC-02): the same items and GST as an invoice, numbered when made (QT/26-27/0001), with a validity date.
 * Draft → Sent → Accepted or Rejected; an accepted quotation becomes a draft invoice with one click, and the office
 * checks and issues it on the invoice form.
 */
@Service
public class QuotationService {

	/** A quotation as the form sends it. */
	public record QuotationForm(Long clientId, LocalDate quoteDate, LocalDate validUntil, String reference, String notes,
			String terms, List<InvoiceForm.Line> lines, Integer version, BigDecimal gstRate, Boolean igst) {

		/** Without the IGST toggle: the client's state decides. */
		public QuotationForm(Long clientId, LocalDate quoteDate, LocalDate validUntil, String reference, String notes,
				String terms, List<InvoiceForm.Line> lines, Integer version, BigDecimal gstRate) {
			this(clientId, quoteDate, validUntil, reference, notes, terms, lines, version, gstRate, null);
		}

		/** Without a GST rate: the company's default applies. */
		public QuotationForm(Long clientId, LocalDate quoteDate, LocalDate validUntil, String reference, String notes,
				String terms, List<InvoiceForm.Line> lines, Integer version) {
			this(clientId, quoteDate, validUntil, reference, notes, terms, lines, version, null, null);
		}
	}

	private static final String QUOTATION = "QUOTATION";
	private static final int DEFAULT_VALID_DAYS = 30;
	/** Where a quotation may go from each status. */
	private static final Map<String, Set<String>> NEXT = Map.of("DRAFT", Set.of("SENT", "ACCEPTED", "REJECTED"), "SENT",
			Set.of("ACCEPTED", "REJECTED"), "ACCEPTED", Set.of(), "REJECTED", Set.of());

	private final JdbcClient jdbc;
	private final Books books;
	private final SetupService setup;
	private final CrmAudit audit;
	private final Today today;

	public QuotationService(JdbcClient jdbc, Books books, SetupService setup, CrmAudit audit, Today today) {
		this.jdbc = jdbc;
		this.books = books;
		this.setup = setup;
		this.audit = audit;
		this.today = today;
	}

	/* ---------- Reading ---------- */

	public Map<String, Object> list(String status, String q, SessionUser user) {
		AccountsAccess.requireView(user);
		List<Map<String, Object>> rows = jdbc.sql("""
				SELECT qt.id, qt.quote_no AS "quoteNo", qt.status, qt.quote_date AS "quoteDate", qt.valid_until AS "validUntil",
				       qt.client_id AS "clientId", c.name AS "clientName", c.city AS "clientCity", qt.total,
				       qt.invoice_id AS "invoiceId", i.invoice_no AS "invoiceNo"
				FROM quotation qt
				JOIN client c ON c.id = qt.client_id
				LEFT JOIN invoice i ON i.id = qt.invoice_id
				WHERE (CAST(:status AS text) IS NULL OR qt.status = :status)
				  AND (CAST(:q AS text) IS NULL OR lower(qt.quote_no) LIKE :q OR c.name_norm LIKE :q)
				ORDER BY qt.quote_date DESC, qt.id DESC
				LIMIT 500""")
			.param("status", Checks.text(status, 10, "status", "Status"), Types.VARCHAR)
			.param("q", Checks.like(q), Types.VARCHAR)
			.query(JsonRow.MAPPER)
			.list();
		rows.forEach(this::addExpired);
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("items", rows);
		result.put("canManage", AccountsAccess.canManage(user));
		return result;
	}

	public Map<String, Object> get(long id, SessionUser user) {
		AccountsAccess.requireView(user);
		Map<String, Object> quote = jdbc.sql("""
				SELECT qt.id, qt.quote_no AS "quoteNo", qt.status, qt.client_id AS "clientId", qt.quote_date AS "quoteDate",
				       qt.valid_until AS "validUntil", qt.reference, qt.intra_state AS "intraState", qt.gst_rate AS "gstRate",
				       qt.taxable, qt.cgst, qt.sgst, qt.igst, qt.round_off AS "roundOff", qt.total, qt.notes, qt.terms,
				       qt.invoice_id AS "invoiceId", i.invoice_no AS "invoiceNo", i.status AS "invoiceStatus", qt.version,
				       c.name AS "billName", c.gstin AS "billGstin", c.phone AS "billPhone", c.email AS "billEmail", c.state AS "billState", c.state_code AS "billStateCode",
				       concat_ws(', ', nullif(c.address, ''), nullif(c.city, ''), nullif(c.state, '')) AS "billAddress"
				FROM quotation qt
				JOIN client c ON c.id = qt.client_id
				LEFT JOIN invoice i ON i.id = qt.invoice_id
				WHERE qt.id = :id""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(() -> ApiException.notFound("Quotation not found"));
		addExpired(quote);
		quote.put("lines", jdbc.sql("""
				SELECT description, sac_code AS "sacCode", equipment_id AS "equipmentId", quantity, unit_price AS "unitPrice",
				       discount_pct AS "discountPct", amount
				FROM quotation_line WHERE quotation_id = :id ORDER BY position""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.list());
		quote.put("company", setup.profile());
		boolean manage = AccountsAccess.canManage(user);
		String status = (String) quote.get("status");
		quote.put("canEdit", manage && ("DRAFT".equals(status) || "SENT".equals(status)));
		quote.put("next", manage ? List.copyOf(NEXT.get(status)) : List.of());
		boolean converted = quote.get("invoiceId") != null && !"CANCELLED".equals(quote.get("invoiceStatus"));
		quote.put("canConvert", manage && "ACCEPTED".equals(status) && !converted);
		return quote;
	}

	/* ---------- Writing ---------- */

	@Transactional
	public Map<String, Object> create(QuotationForm form, SessionUser user) {
		AccountsAccess.requireManage(user);
		Checked checked = check(form);
		String number = books.nextNumber(QUOTATION, "QT", checked.date());
		long id = jdbc.sql("""
				INSERT INTO quotation (quote_no, client_id, quote_date, valid_until, reference, intra_state, gst_rate, notes,
				                       terms, created_by)
				VALUES (:no, :clientId, :date, :validUntil, :reference, TRUE, 0, :notes, :terms, :userId)
				RETURNING id""")
			.param("no", number)
			.param("clientId", checked.clientId())
			.param("date", checked.date())
			.param("validUntil", checked.validUntil())
			.param("reference", checked.reference(), Types.VARCHAR)
			.param("notes", checked.notes(), Types.VARCHAR)
			.param("terms", checked.terms(), Types.VARCHAR)
			.param("userId", user.id())
			.query(Long.class)
			.single();
		BigDecimal total = writeLines(id, checked);
		audit.record(user, "CREATE", QUOTATION, id, Map.of("quoteNo", number, "total", total.toPlainString()));
		return Map.of("id", id, "quoteNo", number);
	}

	/** A draft or sent quotation can still be changed; an accepted or rejected one can't. */
	@Transactional
	public Map<String, Object> update(long id, QuotationForm form, SessionUser user) {
		AccountsAccess.requireManage(user);
		Map<String, Object> row = lock(id, form.version());
		if (!Set.of("DRAFT", "SENT").contains(row.get("status"))) {
			throw ApiException.conflict(null, "An accepted or rejected quotation can't be changed. Make a new one");
		}
		Checked checked = check(form);
		jdbc.sql("""
				UPDATE quotation SET client_id = :clientId, quote_date = :date, valid_until = :validUntil,
				    reference = :reference, notes = :notes, terms = :terms, version = version + 1, updated_at = now()
				WHERE id = :id""")
			.param("clientId", checked.clientId())
			.param("date", checked.date())
			.param("validUntil", checked.validUntil())
			.param("reference", checked.reference(), Types.VARCHAR)
			.param("notes", checked.notes(), Types.VARCHAR)
			.param("terms", checked.terms(), Types.VARCHAR)
			.param("id", id)
			.update();
		jdbc.sql("DELETE FROM quotation_line WHERE quotation_id = :id").param("id", id).update();
		BigDecimal total = writeLines(id, checked);
		audit.record(user, "UPDATE", QUOTATION, id, Map.of("total", total.toPlainString()));
		return Map.of("id", id, "quoteNo", row.get("quote_no"));
	}

	/** Sent, accepted or rejected, along the allowed path. */
	@Transactional
	public Map<String, Object> setStatus(long id, String rawStatus, Integer version, SessionUser user) {
		AccountsAccess.requireManage(user);
		Map<String, Object> row = lock(id, version);
		String status = Checks.oneOf(NEXT.keySet(), rawStatus, "status", "Status");
		if (!NEXT.get((String) row.get("status")).contains(status)) {
			throw ApiException.conflict("status", "A " + ((String) row.get("status")).toLowerCase() + " quotation can't be marked "
					+ status.toLowerCase());
		}
		jdbc.sql("UPDATE quotation SET status = :status, version = version + 1, updated_at = now() WHERE id = :id")
			.param("status", status)
			.param("id", id)
			.update();
		audit.record(user, "STATUS", QUOTATION, id, Map.of("from", row.get("status"), "to", status));
		return Map.of("id", id, "status", status);
	}

	/**
	 * An accepted quotation becomes a draft invoice with the same client and items, dated today. Once its invoice
	 * exists (and is not cancelled) it can't be converted again.
	 */
	@Transactional
	public Map<String, Object> convert(long id, Integer version, SessionUser user) {
		AccountsAccess.requireManage(user);
		Map<String, Object> row = lock(id, version);
		if (!"ACCEPTED".equals(row.get("status"))) {
			throw ApiException.conflict(null, "Only an accepted quotation can become an invoice");
		}
		Map<String, Object> current = get(id, user);
		if (!Boolean.TRUE.equals(current.get("canConvert"))) {
			throw ApiException.conflict(null, "This quotation is already on invoice "
					+ (current.get("invoiceNo") == null ? "(a draft)" : current.get("invoiceNo")));
		}
		Map<String, Object> client = jdbc.sql("SELECT name, state, state_code AS \"stateCode\" FROM client WHERE id = :id")
			.param("id", current.get("clientId"))
			.query(JsonRow.MAPPER)
			.single();
		LocalDate date = today.date();
		int days = ((Number) setup.profile().get("paymentDays")).intValue();
		long invoiceId = jdbc.sql("""
				INSERT INTO invoice (status, client_id, invoice_date, due_date, reference, bill_name, bill_state,
				                     bill_state_code, intra_state, gst_rate, taxable, cgst, sgst, igst, round_off, total, notes,
				                     terms, created_by)
				SELECT 'DRAFT', qt.client_id, :date, :due, coalesce(qt.reference, qt.quote_no), :name, :state, :stateCode,
				       qt.intra_state, qt.gst_rate, qt.taxable, qt.cgst, qt.sgst, qt.igst, qt.round_off, qt.total, qt.notes,
				       qt.terms, :userId
				FROM quotation qt WHERE qt.id = :id
				RETURNING id""")
			.param("date", date)
			.param("due", date.plusDays(days))
			.param("name", client.get("name"))
			.param("state", client.get("state") == null ? "" : client.get("state"))
			.param("stateCode", client.get("stateCode"))
			.param("userId", user.id())
			.param("id", id)
			.query(Long.class)
			.single();
		jdbc.sql("""
				INSERT INTO invoice_line (invoice_id, position, description, sac_code, equipment_id, quantity, unit_price,
				                          discount_pct, amount)
				SELECT :invoiceId, position, description, sac_code, equipment_id, quantity, unit_price, discount_pct, amount
				FROM quotation_line WHERE quotation_id = :id""")
			.param("invoiceId", invoiceId)
			.param("id", id)
			.update();
		jdbc.sql("UPDATE quotation SET invoice_id = :invoiceId, version = version + 1, updated_at = now() WHERE id = :id")
			.param("invoiceId", invoiceId)
			.param("id", id)
			.update();
		audit.record(user, "CONVERT", QUOTATION, id, Map.of("invoiceId", invoiceId));
		return Map.of("id", id, "invoiceId", invoiceId);
	}

	/* ---------- Rules ---------- */

	private record Checked(long clientId, LocalDate date, LocalDate validUntil, String reference, String notes,
			String terms, List<InvoiceForm.Line> lines, BigDecimal gstRate, Boolean igst) {
	}

	private Checked check(QuotationForm form) {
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
		LocalDate date = form.quoteDate() == null ? today.date() : Checks.date(form.quoteDate(), "quoteDate", "Quotation date");
		if (date.isAfter(today.date())) {
			throw ApiException.invalid("quoteDate", "Quotation date can't be in the future");
		}
		LocalDate valid = form.validUntil() == null ? date.plusDays(DEFAULT_VALID_DAYS)
				: Checks.date(form.validUntil(), "validUntil", "Valid until");
		if (valid.isBefore(date)) {
			throw ApiException.invalid("validUntil", "Valid until can't be before the quotation date");
		}
		List<InvoiceForm.Line> lines = books.cleanLines(form.lines(), form.clientId(),
				(String) setup.profile().get("sacCode"), "quotation");
		return new Checked(form.clientId(), date, valid, Checks.text(form.reference(), 120, "reference", "Reference"),
				Checks.text(form.notes(), 2000, "notes", "Notes"), Checks.text(form.terms(), 2000, "terms", "Terms"), lines,
				form.gstRate(), form.igst());
	}

	/** Items, GST type and totals, the same way as an invoice. */
	private BigDecimal writeLines(long id, Checked checked) {
		Map<String, Object> profile = setup.profile();
		boolean intra = checked.igst() != null ? !checked.igst()
				: books.clientStateCode(checked.clientId()).equals(profile.get("companyStateCode"));
		BigDecimal rate = Books.gstRate(checked.gstRate(), (BigDecimal) profile.get("gstRate"));
		List<InvoiceMath.Line> math = new ArrayList<>();
		for (int n = 0; n < checked.lines().size(); n++) {
			InvoiceForm.Line line = checked.lines().get(n);
			InvoiceMath.Line m = new InvoiceMath.Line(line.quantity(), line.unitPrice(), line.discountPct());
			math.add(m);
			jdbc.sql("""
					INSERT INTO quotation_line (quotation_id, position, description, sac_code, equipment_id, quantity,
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
				UPDATE quotation SET intra_state = :intra, gst_rate = :rate, taxable = :taxable, cgst = :cgst, sgst = :sgst,
				    igst = :igst, round_off = :roundOff, total = :total
				WHERE id = :id""")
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
		return totals.total();
	}

	/** A quotation past its validity that was never accepted or rejected. */
	private void addExpired(Map<String, Object> row) {
		boolean open = Set.of("DRAFT", "SENT").contains(row.get("status"));
		row.put("expired", open && LocalDate.parse((String) row.get("validUntil")).isBefore(today.date()));
	}

	private Map<String, Object> lock(long id, Integer version) {
		Map<String, Object> row = jdbc.sql("SELECT status, version, quote_no FROM quotation WHERE id = :id FOR UPDATE")
			.param("id", id)
			.query((rs, n) -> {
				Map<String, Object> r = new LinkedHashMap<>();
				r.put("status", rs.getString("status"));
				r.put("version", rs.getInt("version"));
				r.put("quote_no", rs.getString("quote_no"));
				return r;
			})
			.optional()
			.orElseThrow(() -> ApiException.notFound("Quotation not found"));
		if (version == null || version != (int) row.get("version")) {
			throw ApiException.conflict(null, "Someone else changed this quotation. Open it again to see the change");
		}
		return row;
	}
}
