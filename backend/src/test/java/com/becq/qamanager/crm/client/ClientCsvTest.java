package com.becq.qamanager.crm.client;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;

class ClientCsvTest {

	@Test
	void phoneNumbersKeepTheirPlusAndFormulasDoNot() {
		assertThat(ClientCsv.cell("+91 98430 12345")).isEqualTo("\"+91 98430 12345\"");
		assertThat(ClientCsv.cell("+91-98430-12345")).isEqualTo("\"+91-98430-12345\"");
		for (String formula : List.of("=1+1", "+SUM(A1)", "@x", "-2+3", "+", "+91+1")) {
			assertThat(ClientCsv.cell(formula)).as(formula).startsWith("\"'");
		}
	}
}
