package com.becq.qamanager.accounts;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** One payment spread over several invoices of a client (FR-AC-04): what each invoice gets, and the shared details. */
public record SplitReceiptForm(LocalDate receiptDate, String mode, String reference, String notes, List<Part> parts) {

	public record Part(Long invoiceId, BigDecimal amount, BigDecimal tds) {
	}
}
