package com.becq.qamanager.accounts;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * The Swipe-style invoice form. issue = false keeps a draft without a number; issue = true gives the next number.
 * payment, when given with issue, records money received at the same time ("record payment while saving").
 */
public record InvoiceForm(Long clientId, Long requestId, LocalDate invoiceDate, LocalDate dueDate, String reference,
		String notes, String terms, List<Line> lines, Boolean issue, Integer version, ReceiptForm payment) {

	public record Line(String description, String sacCode, Long equipmentId, BigDecimal quantity, BigDecimal unitPrice,
			BigDecimal discountPct) {
	}
}
