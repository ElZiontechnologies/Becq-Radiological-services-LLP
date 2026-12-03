package com.becq.qamanager.crm.common;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;

import org.junit.jupiter.api.Test;

class NumberSeriesFormatTest {

	@Test
	void putsTheYearOfTheDateInThePrefix() {
		assertThat(NumberSeriesService.format("BRS/{YY}/RN/", 7, 4, LocalDate.of(2026, 11, 30))).isEqualTo("BRS/26/RN/0007");
		assertThat(NumberSeriesService.format("CL-", 12345, 4, LocalDate.of(2026, 11, 30))).isEqualTo("CL-12345");
	}
}
