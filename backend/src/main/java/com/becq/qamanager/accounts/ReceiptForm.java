package com.becq.qamanager.accounts;

import java.math.BigDecimal;
import java.time.LocalDate;

/** Money received (AC-06): amount paid, TDS the client deducted, how it came and its reference. */
public record ReceiptForm(LocalDate receiptDate, BigDecimal amount, BigDecimal tds, String mode, String reference,
		String notes) {
}
