package com.becq.qamanager.accounts;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * The Swipe-style invoice form. issue = false keeps a draft without a number; issue = true gives the next number.
 * payment, when given with issue, records money received at the same time ("record payment while saving").
 * gstRate is typed on the form (0 to 28%); empty takes the company's default rate.
 * igst is the form's IGST toggle: true taxes it all as IGST, false as CGST + SGST, empty decides from the client's state.
 * withGst is the choice made first: with GST the invoice is numbered INV/.. and needs the client's GSTIN (clientGstin, or the one
 * saved on the client); without GST it carries no tax and is numbered INVA/.. in its own series. Empty means with GST.
 */
public record InvoiceForm(Long clientId, Long requestId, LocalDate invoiceDate, LocalDate dueDate, String reference,
		String notes, String terms, List<Line> lines, Boolean issue, Integer version, ReceiptForm payment,
		BigDecimal gstRate, Boolean igst, Boolean withGst, String clientGstin) {

	/** With GST, the client's saved GSTIN. */
	public InvoiceForm(Long clientId, Long requestId, LocalDate invoiceDate, LocalDate dueDate, String reference,
			String notes, String terms, List<Line> lines, Boolean issue, Integer version, ReceiptForm payment,
			BigDecimal gstRate, Boolean igst) {
		this(clientId, requestId, invoiceDate, dueDate, reference, notes, terms, lines, issue, version, payment, gstRate,
				igst, null, null);
	}

	/** Without the IGST toggle: the client's state decides. */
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
