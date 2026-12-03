package com.becq.qamanager.accounts;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * The Swipe-style invoice form. issue = false keeps a draft without a number; issue = true gives the next number.
 * payment, when given with issue, records money received at the same time ("record payment while saving").
 * gstRate is typed on the form (0 to 28%); empty takes the company's default rate.
 */
public record InvoiceForm(Long clientId, Long requestId, LocalDate invoiceDate, LocalDate dueDate, String reference,
		String notes, String terms, List<Line> lines, Boolean issue, Integer version, ReceiptForm payment,
		BigDecimal gstRate) {

	/** Without a GST rate: the company's default applies. */
	public InvoiceForm(Long clientId, Long requestId, LocalDate invoiceDate, LocalDate dueDate, String reference,
			String notes, String terms, List<Line> lines, Boolean issue, Integer version, ReceiptForm payment) {
		this(clientId, requestId, invoiceDate, dueDate, reference, notes, terms, lines, issue, version, payment, null);
	}

	public record Line(String description, String sacCode, Long equipmentId, BigDecimal quantity, BigDecimal unitPrice,
			BigDecimal discountPct) {
	}
}
