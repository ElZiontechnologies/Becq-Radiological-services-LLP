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
 * Credit and debit notes against an issued invoice (AC-08). A credit note lowers what the client owes, a debit note
 * raises it; both are taxed the way the invoice was (same GST type and rate). Like invoices they are never edited or
 * deleted, only cancelled with a reason.
 */
@Service
public class NoteService {

	/** A note: CREDIT or DEBIT, its date, why, and the taxable value; tax is added the way the invoice was taxed. */
	public record NoteForm(String kind, LocalDate noteDate, String reason, BigDecimal taxable) {
	}

	private static final Set<String> KINDS = Set.of("CREDIT", "DEBIT");
	private static final String NOTE = "INVOICE_NOTE";

	private final JdbcClient jdbc;
	private final Books books;
	private final SetupService setup;
	private final CrmAudit audit;
	private final Today today;

	public NoteService(JdbcClient jdbc, Books books, SetupService setup, CrmAudit audit, Today today) {
		this.jdbc = jdbc;
		this.books = books;
		this.setup = setup;
		this.audit = audit;
		this.today = today;
	}

	public List<Map<String, Object>> list(String kind, SessionUser user) {
		AccountsAccess.requireView(user);
		return jdbc.sql("""
				SELECT n.id, n.note_no AS "noteNo", n.kind, n.status, n.note_date AS "noteDate", n.reason, n.taxable,
				       n.cgst, n.sgst, n.igst, n.total, n.cancel_reason AS "cancelReason",
				       i.id AS "invoiceId", i.invoice_no AS "invoiceNo", i.client_id AS "clientId", i.bill_name AS "clientName"
				FROM invoice_note n JOIN invoice i ON i.id = n.invoice_id
				WHERE CAST(:kind AS text) IS NULL OR n.kind = :kind
				ORDER BY n.note_date DESC, n.id DESC
				LIMIT 500""")
			.param("kind", Checks.text(kind, 6, "kind", "Kind"), Types.VARCHAR)
			.query(JsonRow.MAPPER)
			.list();
	}

	/** One note with its invoice's buyer and the company details, for printing. */
	public Map<String, Object> get(long id, SessionUser user) {
		AccountsAccess.requireView(user);
		Map<String, Object> note = jdbc.sql("""
				SELECT n.id, n.note_no AS "noteNo", n.kind, n.status, n.note_date AS "noteDate", n.reason, n.taxable,
				       n.cgst, n.sgst, n.igst, n.round_off AS "roundOff", n.total, n.cancel_reason AS "cancelReason",
				       i.id AS "invoiceId", i.invoice_no AS "invoiceNo", i.invoice_date AS "invoiceDate",
				       i.bill_name AS "billName", i.bill_address AS "billAddress", i.bill_gstin AS "billGstin",
				       i.bill_phone AS "billPhone", i.bill_email AS "billEmail",
				       i.bill_state AS "billState", i.bill_state_code AS "billStateCode", i.intra_state AS "intraState",
				       i.gst_rate AS "gstRate"
				FROM invoice_note n JOIN invoice i ON i.id = n.invoice_id
				WHERE n.id = :id""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(() -> ApiException.notFound("Note not found"));
		note.put("company", setup.profile());
		note.put("canCancel", AccountsAccess.canManage(user) && "ISSUED".equals(note.get("status")));
		return note;
	}

	/** A credit note can't take the invoice below zero; a debit note can be any amount. */
	@Transactional
	public Map<String, Object> create(long invoiceId, NoteForm form, SessionUser user) {
		AccountsAccess.requireManage(user);
		String kind = Checks.oneOf(KINDS, form.kind(), "kind", "Note type");
		Map<String, Object> invoice = jdbc.sql("""
				SELECT i.status, i.invoice_no AS "invoiceNo", i.invoice_date AS "invoiceDate", i.intra_state AS "intraState",
				       i.gst_rate AS "gstRate", """ + Books.NET_VALUE + """
				 AS "netValue"
				FROM invoice i WHERE i.id = :id FOR UPDATE""")
			.param("id", invoiceId)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(() -> ApiException.notFound("Invoice not found"));
		if (!"ISSUED".equals(invoice.get("status"))) {
			throw ApiException.conflict(null, "Notes can be made only against an issued invoice");
		}
		LocalDate date = form.noteDate() == null ? today.date() : Checks.date(form.noteDate(), "noteDate", "Note date");
		if (date.isAfter(today.date())) {
			throw ApiException.invalid("noteDate", "Note date can't be in the future");
		}
		if (date.isBefore(LocalDate.parse((String) invoice.get("invoiceDate")))) {
			throw ApiException.invalid("noteDate", "Note date can't be before the invoice date");
		}
		String reason = Checks.reason(form.reason(), 10, 500);
		BigDecimal taxable = form.taxable();
		if (taxable == null || taxable.signum() <= 0 || taxable.scale() > 2) {
			throw ApiException.invalid("taxable", "Enter the taxable value in rupees, at most 2 decimals");
		}
		Books.requireSensible(taxable, "taxable", "Taxable value");
		InvoiceMath.Totals totals = InvoiceMath.totals(List.of(new InvoiceMath.Line(BigDecimal.ONE, taxable, BigDecimal.ZERO)),
				(BigDecimal) invoice.get("gstRate"), (Boolean) invoice.get("intraState"));
		// AC-21: up to what the invoice is worth after earlier notes, paid or not. Past the balance, the client's
		// overpayment becomes their advance, adjusted later against another of their invoices.
		BigDecimal netValue = (BigDecimal) invoice.get("netValue");
		if ("CREDIT".equals(kind) && totals.total().compareTo(netValue) > 0) {
			throw ApiException.invalid("taxable", "With GST this credit note is ₹" + totals.total().toPlainString()
					+ ", more than the invoice's ₹" + netValue.toPlainString());
		}
		String number = books.nextNumber("CREDIT".equals(kind) ? "CREDIT_NOTE" : "DEBIT_NOTE",
				"CREDIT".equals(kind) ? "CN" : "DN", date);
		long id = jdbc.sql("""
				INSERT INTO invoice_note (note_no, kind, invoice_id, note_date, reason, taxable, cgst, sgst, igst, round_off,
				                          total, created_by)
				VALUES (:no, :kind, :invoiceId, :date, :reason, :taxable, :cgst, :sgst, :igst, :roundOff, :total, :userId)
				RETURNING id""")
			.param("no", number)
			.param("kind", kind)
			.param("invoiceId", invoiceId)
			.param("date", date)
			.param("reason", reason)
			.param("taxable", totals.taxable())
			.param("cgst", totals.cgst())
			.param("sgst", totals.sgst())
			.param("igst", totals.igst())
			.param("roundOff", totals.roundOff())
			.param("total", totals.total())
			.param("userId", user.id())
			.query(Long.class)
			.single();
		audit.record(user, "CREATE", NOTE, id,
				Map.of("noteNo", number, "invoiceNo", invoice.get("invoiceNo"), "total", totals.total().toPlainString()));
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("id", id);
		result.put("noteNo", number);
		result.put("total", totals.total());
		return result;
	}

	/** The number stays used. A debit note can't be cancelled once the money it asked for has been received. */
	@Transactional
	public Map<String, Object> cancel(long id, String rawReason, SessionUser user) {
		AccountsAccess.requireManage(user);
		Map<String, Object> note = jdbc.sql("""
				SELECT n.note_no AS "noteNo", n.kind, n.status, n.total, n.invoice_id AS "invoiceId"
				FROM invoice_note n WHERE n.id = :id FOR UPDATE""")
			.param("id", id)
			.query(JsonRow.MAPPER)
			.optional()
			.orElseThrow(() -> ApiException.notFound("Note not found"));
		if (!"ISSUED".equals(note.get("status"))) {
			throw ApiException.conflict(null, "This note is already cancelled");
		}
		String reason = Checks.reason(rawReason, 10, 500);
		// The invoice first, as receipts and advance adjustments lock it, so its balance can't change underneath.
		jdbc.sql("SELECT id FROM invoice WHERE id = :id FOR UPDATE").param("id", note.get("invoiceId")).query(Long.class).single();
		if ("DEBIT".equals(note.get("kind"))) {
			BigDecimal balance = jdbc.sql("SELECT " + Books.BALANCE + " FROM invoice i WHERE i.id = :id FOR UPDATE")
				.param("id", note.get("invoiceId"))
				.query(BigDecimal.class)
				.single();
			if (balance.subtract((BigDecimal) note.get("total")).signum() < 0) {
				throw ApiException.conflict(null, "The money for this debit note has been received, so it can't be cancelled");
			}
		}
		jdbc.sql("UPDATE invoice_note SET status = 'CANCELLED', cancel_reason = :reason, cancelled_at = now() WHERE id = :id")
			.param("reason", reason)
			.param("id", id)
			.update();
		if ("CREDIT".equals(note.get("kind"))) {
			books.requireMovedAdvanceStillHeld(((Number) note.get("invoiceId")).longValue(), "cancelling this credit note");
		}
		audit.record(user, "CANCEL", NOTE, id, Map.of("noteNo", note.get("noteNo"), "reason", reason));
		return Map.of("id", id, "noteNo", note.get("noteNo"));
	}
}
