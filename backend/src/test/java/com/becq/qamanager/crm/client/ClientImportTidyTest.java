package com.becq.qamanager.crm.client;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.Map;

import org.junit.jupiter.api.Test;

/** Values written the many ways sheets write them still land in the client form's own shape. */
class ClientImportTidyTest {

	private static Map<String, String> row(String... pairs) {
		Map<String, String> row = new HashMap<>();
		if (pairs.length % 2 != 0) {
			throw new IllegalArgumentException("row() takes heading, value pairs");
		}
		for (int i = 0; i + 1 < pairs.length; i += 2) {
			row.put(pairs[i], pairs[i + 1]);
		}
		return row;
	}

	@Test
	void noCityMeansTheDistrict() {
		assertThat(ClientImportService.fields(row("name", "Sample Hospital", "district", "Salem", "state", "Tamil Nadu")))
			.containsEntry("city", "Salem")
			.containsEntry("district", "Salem");
		assertThat(ClientImportService.fields(row("city", "Attur", "district", "Salem"))).containsEntry("city", "Attur");
	}

	@Test
	void cellsThatMeanNothingAreBlank() {
		Map<String, String> f = ClientImportService.fields(row("name", "A", "email", "NIL", "phone", "-", "gstin", "N/A", "pin", "na"));
		assertThat(f).containsOnlyKeys("name");
	}

	@Test
	void pinPhoneAndEmailAreTidied() {
		Map<String, String> f = ClientImportService.fields(row("pin", "636 007", "phone", "9000010001 / 9000010002",
				"email", "office@a.example, accounts@a.example", "contact", "Sample Contact", "contactPhone", "9000010003.0"));
		assertThat(f).containsEntry("pin", "636007")
			.containsEntry("phone", "9000010001")
			.containsEntry("email", "office@a.example")
			.containsEntry("contactPhone", "9000010003");
	}

	@Test
	void statesAsSheetsWriteThem() {
		assertThat(ClientImportService.fields(row("state", "TAMILNADU"))).containsEntry("state", "Tamil Nadu");
		assertThat(ClientImportService.fields(row("state", "TN"))).containsEntry("state", "Tamil Nadu");
		assertThat(ClientImportService.fields(row("state", "Pondicherry"))).containsEntry("state", "Puducherry");
		assertThat(ClientImportService.fields(row("state", "jammu & kashmir"))).containsEntry("state", "Jammu and Kashmir");
		assertThat(IndianStates.byName("Narnia")).isEmpty();
	}

	@Test
	void aContactNumberWithNoContactIsTheHospitals() {
		assertThat(ClientImportService.fields(row("name", "A", "contactPhone", "9000010003", "contactEmail", "a@a.example")))
			.containsEntry("phone", "9000010003")
			.containsEntry("email", "a@a.example")
			.doesNotContainKeys("contact", "contactPhone", "contactEmail");
		assertThat(ClientImportService.fields(row("phone", "9000010001", "contactPhone", "9000010003")))
			.containsEntry("contact", "Contact person")
			.containsEntry("contactPhone", "9000010003");
	}
}
