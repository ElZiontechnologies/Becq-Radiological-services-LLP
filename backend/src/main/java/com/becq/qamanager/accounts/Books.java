package com.becq.qamanager.accounts;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * What invoices, quotations and notes share: document numbers per financial year, the checks on items, and how an
 * invoice's balance is worked out.
 */
@Component
public class Books {

	/** Receipts and TDS against invoice alias i. */
	static final String SETTLED = "coalesce((SELECT sum(rc.amount + rc.tds) FROM receipt rc WHERE rc.invoice_id = i.id AND rc.reversed_at IS NULL), 0)";
	/** Issued credit notes against invoice alias i. */
	static final String CREDITS = "coalesce((SELECT sum(n.total) FROM invoice_note n WHERE n.invoice_id = i.id"
			+ " AND n.kind = 'CREDIT' AND n.status = 'ISSUED'), 0)";
	/** Issued debit notes against invoice alias i. */
	static final String DEBITS = "coalesce((SELECT sum(n.total) FROM invoice_note n WHERE n.invoice_id = i.id"
			+ " AND n.kind = 'DEBIT' AND n.status = 'ISSUED'), 0)";
	/** The client's advance adjusted onto invoice alias i from another of their invoices. */
	static final String ADVANCE_IN = "coalesce((SELECT sum(a.amount) FROM advance_adjustment a WHERE a.to_invoice_id = i.id"
			+ " AND a.reversed_at IS NULL), 0)";
	/** The advance on invoice alias i moved to the client's other invoices. */
	static final String ADVANCE_OUT = "coalesce((SELECT sum(a.amount) FROM advance_adjustment a WHERE a.from_invoice_id = i.id"
			+ " AND a.reversed_at IS NULL), 0)";
	/**
	 * What the client still owes on invoice alias i: total, plus debit notes, less credit notes, receipts and TDS, and the
	 * advance adjusted onto it. Below zero (a credit note after payment) the client has that much advance with BECQ, until
	 * it is adjusted onto another invoice.
	 */
	static final String BALANCE = "(i.total + " + DEBITS + " - " + CREDITS + " - " + SETTLED + " - " + ADVANCE_IN + " + "
			+ ADVANCE_OUT + ")";
	/** The invoice's value after notes: what a credit note can't go past. */
	static final String NET_VALUE = "(i.total + " + DEBITS + " - " + CREDITS + ")";

	private static final int MAX_LINES = 50;
	private static final BigDecimal MAX_QUANTITY = BigDecimal.valueOf(9999);
	/** No single amount reaches ₹100 crore; more is a typing mistake, and the columns could not hold it with tax. */
	private static final BigDecimal MAX_AMOUNT = new BigDecimal("999999999.99");

	private final JdbcClient jdbc;

	public Books(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/**
	 * The next number of the date's financial year for a series, as PREFIX/26-27/0001. The row stays locked until the
	 * transaction ends, so two documents saved at once get different numbers and a failed save leaves no gap.
	 */
	String nextNumber(String series, String prefix, LocalDate date) {
		int number = jdbc.sql("""
				INSERT INTO accounts_number (series, financial_year, next_number) VALUES (:series, :fy, 2)
				ON CONFLICT (series, financial_year) DO UPDATE SET next_number = accounts_number.next_number + 1
				RETURNING next_number - 1""")
			.param("series", series)
			.param("fy", InvoiceMath.financialYear(date))
			.query(Integer.class)
			.single();
		return InvoiceMath.invoiceNumber(prefix, date, number);
	}

	/**
	 * Called after a receipt is reversed or a credit note cancelled, inside that change's transaction. If the invoice's
	 * advance was already adjusted onto other invoices and the change takes that advance away (the invoice now owes money
	 * again), the change is refused and rolled back: the adjustment has to be reversed first, so the other invoice owes
	 * its full amount again instead of keeping an advance that no longer exists.
	 */
	void requireMovedAdvanceStillHeld(long invoiceId, String change) {
		List<String> movedTo = jdbc.sql("""
				SELECT DISTINCT t.invoice_no FROM advance_adjustment a JOIN invoice t ON t.id = a.to_invoice_id
				WHERE a.from_invoice_id = :id AND a.reversed_at IS NULL
				  AND (SELECT """ + BALANCE + """
				 FROM invoice i WHERE i.id = :id) > 0
				ORDER BY t.invoice_no""")
			.param("id", invoiceId)
			.query(String.class)
			.list();
		if (!movedTo.isEmpty()) {
			throw ApiException.conflict(null, "The advance from this invoice is adjusted on " + String.join(", ", movedTo)
					+ ". Reverse that adjustment before " + change);
		}
	}

	/** Refuses an amount no bill of BECQ can have. Null passes; whether it is required is the caller's check. */
	static void requireSensible(BigDecimal amount, String field, String label) {
		if (amount != null && amount.compareTo(MAX_AMOUNT) > 0) {
			throw ApiException.invalid(field, label + " must be less than ₹100 crore");
		}
	}

	/** Checked and cleaned items of an invoice or quotation; an empty SAC code takes the company's. */
	List<InvoiceForm.Line> cleanLines(List<InvoiceForm.Line> given, long clientId, String defaultSac, String document) {
		return cleanLines(given, clientId, defaultSac, document, false);
	}

	/** requireSac: every item must carry its own SAC code (an invoice with GST), nothing is filled in for it. */
	List<InvoiceForm.Line> cleanLines(List<InvoiceForm.Line> given, long clientId, String defaultSac, String document,
			boolean requireSac) {
		List<InvoiceForm.Line> lines = given == null ? List.of() : given;
		if (lines.isEmpty()) {
			throw ApiException.invalid("lines", "Add at least one item");
		}
		if (lines.size() > MAX_LINES) {
			throw ApiException.invalid("lines", "A" + (document.startsWith("i") ? "n " : " ") + document
					+ " can have at most " + MAX_LINES + " items");
		}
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
			if (sac == null && requireSac) {
				throw ApiException.invalid("lines", at + "SAC code is required");
			}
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
			requireSensible(line.unitPrice(), "lines", at + "price");
			BigDecimal discount = line.discountPct() == null ? BigDecimal.ZERO : line.discountPct();
			if (discount.signum() < 0 || discount.compareTo(BigDecimal.valueOf(100)) > 0 || discount.scale() > 2) {
				throw ApiException.invalid("lines", at + "discount must be between 0 and 100%");
			}
			if (line.equipmentId() != null) {
				boolean ours = jdbc.sql("SELECT EXISTS (SELECT 1 FROM equipment WHERE id = :id AND client_id = :clientId)")
					.param("id", line.equipmentId())
					.param("clientId", clientId)
					.query(Boolean.class)
					.single();
				if (!ours) {
					throw ApiException.invalid("lines", at + "the machine belongs to another client");
				}
			}
			clean.add(new InvoiceForm.Line(description, sac == null ? defaultSac : sac, line.equipmentId(), qty,
					line.unitPrice(), discount));
		}
		requireSensible(clean.stream()
			.map(line -> InvoiceMath.amount(new InvoiceMath.Line(line.quantity(), line.unitPrice(), line.discountPct())))
			.reduce(BigDecimal.ZERO, BigDecimal::add), "lines", "The total");
		return clean;
	}

	/** The GST rate typed on a form (0 to 28%, at most 2 decimals), or the company's default when left empty. */
	static BigDecimal gstRate(BigDecimal given, BigDecimal fallback) {
		if (given == null) {
			return fallback;
		}
		if (given.signum() < 0 || given.compareTo(BigDecimal.valueOf(28)) > 0 || given.scale() > 2) {
			throw ApiException.invalid("gstRate", "GST rate must be between 0 and 28%");
		}
		return given;
	}

	/**
	 * The calendar year a financial year like "26-27" starts in (2026); empty means the one today falls in. The two
	 * halves must be consecutive years.
	 */
	static int financialYearStart(String given, LocalDate today) {
		String fy = given == null || given.isBlank() ? InvoiceMath.financialYear(today) : given.strip();
		if (fy.matches("[0-9]{2}-[0-9]{2}")) {
			int from = (fy.charAt(0) - '0') * 10 + (fy.charAt(1) - '0');
			int to = (fy.charAt(3) - '0') * 10 + (fy.charAt(4) - '0');
			if ((from + 1) % 100 == to) {
				return 2000 + from;
			}
		}
		throw ApiException.invalid("fy", "Choose a financial year like 26-27");
	}

	/** The client's state decides CGST + SGST or IGST; it must be known. */
	String clientStateCode(long clientId) {
		String code = jdbc.sql("SELECT state_code FROM client WHERE id = :id")
			.param("id", clientId)
			.query(String.class)
			.optional()
			.orElseThrow(() -> ApiException.invalid("clientId", "Client not found"));
		if (code == null || code.isBlank()) {
			throw ApiException.invalid("clientId", "Set the client's state in Client Dashboard first; GST depends on it");
		}
		return code;
	}
}
