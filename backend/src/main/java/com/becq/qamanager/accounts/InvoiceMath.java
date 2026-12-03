package com.becq.qamanager.accounts;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.List;

/**
 * GST invoice arithmetic, with no database (AC-04 and the rounding rule). Line amounts and taxes are kept to the paisa;
 * only the invoice total is rounded to the nearest rupee, and the difference is the round-off.
 */
public final class InvoiceMath {

	private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);
	private static final BigDecimal TWO_HUNDRED = BigDecimal.valueOf(200);

	private InvoiceMath() {
	}

	public record Line(BigDecimal quantity, BigDecimal unitPrice, BigDecimal discountPct) {
	}

	public record Totals(BigDecimal taxable, BigDecimal cgst, BigDecimal sgst, BigDecimal igst, BigDecimal roundOff,
			BigDecimal total) {
	}

	/** Quantity × price, less the line's discount, to the paisa. */
	public static BigDecimal amount(Line line) {
		BigDecimal gross = line.quantity().multiply(line.unitPrice());
		BigDecimal kept = HUNDRED.subtract(line.discountPct() == null ? BigDecimal.ZERO : line.discountPct());
		return gross.multiply(kept).divide(HUNDRED, 2, RoundingMode.HALF_UP);
	}

	/**
	 * Same state as BECQ: half the rate as CGST and half as SGST. Another state: the whole rate as IGST.
	 */
	public static Totals totals(List<Line> lines, BigDecimal gstRate, boolean intraState) {
		BigDecimal taxable = lines.stream().map(InvoiceMath::amount).reduce(BigDecimal.ZERO, BigDecimal::add)
			.setScale(2, RoundingMode.HALF_UP);
		BigDecimal cgst = BigDecimal.ZERO.setScale(2);
		BigDecimal sgst = BigDecimal.ZERO.setScale(2);
		BigDecimal igst = BigDecimal.ZERO.setScale(2);
		if (intraState) {
			cgst = taxable.multiply(gstRate).divide(TWO_HUNDRED, 2, RoundingMode.HALF_UP);
			sgst = cgst;
		}
		else {
			igst = taxable.multiply(gstRate).divide(HUNDRED, 2, RoundingMode.HALF_UP);
		}
		BigDecimal exact = taxable.add(cgst).add(sgst).add(igst);
		BigDecimal total = exact.setScale(0, RoundingMode.HALF_UP).setScale(2);
		return new Totals(taxable, cgst, sgst, igst, total.subtract(exact), total);
	}

	/** India's financial year runs April to March: 2 Dec 2026 is in "26-27", 15 Feb 2027 too. */
	public static String financialYear(LocalDate date) {
		int start = date.getMonthValue() >= 4 ? date.getYear() : date.getYear() - 1;
		return String.format("%02d-%02d", start % 100, (start + 1) % 100);
	}

	/** INV/26-27/0001 */
	public static String invoiceNumber(String prefix, LocalDate date, int number) {
		return String.format("%s/%s/%04d", prefix, financialYear(date), number);
	}
}
