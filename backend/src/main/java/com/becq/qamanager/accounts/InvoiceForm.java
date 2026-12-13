package com.becq.qamanager.accounts;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * The Swipe-style invoice form. issue = false keeps a draft without a number; issue = true gives the next number.
 * payment, when given with issue, records money received at the same time ("record payment while saving").
 * gstRate is typed on the form (0 to 28%); empty takes the company's default rate.
 * withGst is the choice made first: with GST the invoice is numbered INV/.. and needs the client's GSTIN (clientGstin, or the one
 * saved on the client); without GST it carries no tax and is numbered INVA/.. in its own series. Empty means with GST.
 * CGST + SGST or IGST is not chosen on the form: the first two digits of the client's GSTIN (its state) decide it.
 * noGstReason: why an invoice is without GST; needed to issue one (AC-25), ignored with GST.
 */
public record InvoiceForm(Long clientId, Long requestId, LocalDate invoiceDate, LocalDate dueDate, String reference,
		String notes, String terms, List<Line> lines, Boolean issue, Integer version, ReceiptForm payment,
		BigDecimal gstRate, Boolean withGst, String clientGstin, String noGstReason) {

	/** With or without GST, no reason given. */
	public InvoiceForm(Long clientId, Long requestId, LocalDate invoiceDate, LocalDate dueDate, String reference,
			String notes, String terms, List<Line> lines, Boolean issue, Integer version, ReceiptForm payment,
			BigDecimal gstRate, Boolean withGst, String clientGstin) {
		this(clientId, requestId, invoiceDate, dueDate, reference, notes, terms, lines, issue, version, payment, gstRate,
				withGst, clientGstin, null);
	}

	/** With GST, the client's saved GSTIN. */
	public InvoiceForm(Long clientId, Long requestId, LocalDate invoiceDate, LocalDate dueDate, String reference,
			String notes, String terms, List<Line> lines, Boolean issue, Integer version, ReceiptForm payment,
			BigDecimal gstRate) {
		this(clientId, requestId, invoiceDate, dueDate, reference, notes, terms, lines, issue, version, payment, gstRate,
				null, null, null);
	}

	/** Without a GST rate: the company's default applies. */
	public InvoiceForm(Long clientId, Long requestId, LocalDate invoiceDate, LocalDate dueDate, String reference,
			String notes, String terms, List<Line> lines, Boolean issue, Integer version, ReceiptForm payment) {
		this(clientId, requestId, invoiceDate, dueDate, reference, notes, terms, lines, issue, version, payment, null, null,
				null, null);
	}

	public record Line(String description, String sacCode, Long equipmentId, BigDecimal quantity, BigDecimal unitPrice,
			BigDecimal discountPct) {
	}
}
