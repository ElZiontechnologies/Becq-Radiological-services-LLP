package com.becq.qamanager.reports.calculation;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;

import org.junit.jupiter.api.Test;

class NumTest {

	@Test
	void readsWhatAnInstrumentShows() {
		assertThat(Num.parse(" 1,234.50 ")).isEqualByComparingTo("1234.5");
		assertThat(Num.parse("1.2E-3")).isEqualByComparingTo(new BigDecimal("0.0012"));
		assertThat(Num.parse("abc")).isNull();
		assertThat(Num.parse("")).isNull();
	}

	/** Such a number is valid to BigDecimal, but a sum with it needs millions of digits and held the server for minutes. */
	@Test
	void aNumberWithMillionsOfDigitsIsNotAReading() {
		assertThat(Num.parse("1e-99999999")).isNull();
		assertThat(Num.parse("1e99999999")).isNull();
	}

	@Test
	void aCommaGroupsThousandsAndIsNeverADecimalPoint() {
		var nodes = tools.jackson.databind.node.JsonNodeFactory.instance;
		for (String good : java.util.List.of("1,500", "1,00,000", "1,500.5", "1.5")) {
			assertThat(ReadingLimits.problems(nodes.objectNode().put("x", good))).as(good).isEmpty();
		}
		for (String wrong : java.util.List.of("1,5", "62,42", "1,,500")) {
			assertThat(ReadingLimits.problems(nodes.objectNode().put("x", wrong))).as(wrong).hasSize(1);
		}
	}
}
