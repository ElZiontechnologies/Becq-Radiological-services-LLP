package com.becq.qamanager.crm.common;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;

import org.junit.jupiter.api.Test;

class NumberSeriesFormatTest {

	@Test
	void putsTheYearOfTheDateInThePrefix() {
		assertThat(NumberSeriesService.format("BRS/{YY}/RN/", 7, 4, LocalDate.of(2026, 11, 30))).isEqualTo("BRS/26/RN/0007");
		assertThat(NumberSeriesService.format("", 12, 3, LocalDate.of(2026, 11, 30))).isEqualTo("012");
		assertThat(NumberSeriesService.format("", 1234, 3, LocalDate.of(2026, 11, 30))).isEqualTo("1234");
	}

	@Test
	void readsAClientIdTheWayASheetHoldsIt() {
		assertThat(NumberSeriesService.clientId(" 1 ")).isEqualTo("001");
		assertThat(NumberSeriesService.clientId("001")).isEqualTo("001");
		assertThat(NumberSeriesService.clientId("CL-0001")).isEqualTo("001");
		assertThat(NumberSeriesService.clientId("cl-0123")).isEqualTo("123");
		assertThat(NumberSeriesService.clientId("1234")).isEqualTo("1234");
		assertThat(NumberSeriesService.clientId("99999999999999999999")).isEqualTo("99999999999999999999");
		assertThat(NumberSeriesService.clientId("KG Hospital")).isEqualTo("KG Hospital");
	}
}
