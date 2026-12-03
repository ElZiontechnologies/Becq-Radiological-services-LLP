package com.becq.qamanager.accounts;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

import com.becq.qamanager.accounts.InvoiceMath.Line;
import com.becq.qamanager.accounts.InvoiceMath.Totals;
import org.junit.jupiter.api.Test;

class InvoiceMathTest {

	private static Line line(String qty, String price, String discount) {
		return new Line(new BigDecimal(qty), new BigDecimal(price), new BigDecimal(discount));
	}

	private static final BigDecimal RATE = new BigDecimal("18");

	@Test
	void sameStateSplitsTheRateIntoCgstAndSgst() {
		Totals t = InvoiceMath.totals(List.of(line("2", "6000", "0"), line("1", "3500", "0")), RATE, true);
		assertThat(t.taxable()).isEqualByComparingTo("15500");
		assertThat(t.cgst()).isEqualByComparingTo("1395");
		assertThat(t.sgst()).isEqualByComparingTo("1395");
		assertThat(t.igst()).isEqualByComparingTo("0");
		assertThat(t.total()).isEqualByComparingTo("18290");
		assertThat(t.roundOff()).isEqualByComparingTo("0");
	}

	@Test
	void anotherStatePaysIgst() {
		// The PRD's Kerala hospital: other state, so 18% IGST.
		Totals t = InvoiceMath.totals(List.of(line("4", "3200", "0")), RATE, false);
		assertThat(t.cgst()).isEqualByComparingTo("0");
		assertThat(t.igst()).isEqualByComparingTo("2304");
		assertThat(t.total()).isEqualByComparingTo("15104");
	}

	@Test
	void discountsAndRoundingToTheNearestRupee() {
		// 1 × 4999.99 less 10% = 4499.99; CGST and SGST 405.00 each (404.999 rounded); 5309.99 rounds up to 5310.
		Totals t = InvoiceMath.totals(List.of(line("1", "4999.99", "10")), RATE, true);
		assertThat(t.taxable()).isEqualByComparingTo("4499.99");
		assertThat(t.cgst()).isEqualByComparingTo("405.00");
		assertThat(t.total()).isEqualByComparingTo("5310");
		assertThat(t.roundOff()).isEqualByComparingTo("0.01");

		// 1 × 100.40 at 18% IGST = 118.47, rounds down to 118.
		Totals down = InvoiceMath.totals(List.of(line("1", "100.40", "0")), RATE, false);
		assertThat(down.total()).isEqualByComparingTo("118");
		assertThat(down.roundOff()).isEqualByComparingTo("-0.47");
	}

	@Test
	void financialYearsRunFromApril() {
		assertThat(InvoiceMath.financialYear(LocalDate.of(2026, 12, 2))).isEqualTo("26-27");
		assertThat(InvoiceMath.financialYear(LocalDate.of(2027, 3, 31))).isEqualTo("26-27");
		assertThat(InvoiceMath.financialYear(LocalDate.of(2027, 4, 1))).isEqualTo("27-28");
		assertThat(InvoiceMath.financialYear(LocalDate.of(2099, 6, 1))).isEqualTo("99-00");
		assertThat(InvoiceMath.invoiceNumber("INV", LocalDate.of(2026, 12, 2), 12)).isEqualTo("INV/26-27/0012");
	}
}
