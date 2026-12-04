package com.becq.qamanager.crm.equipment;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.Map;

import org.junit.jupiter.api.Test;

/** "Update it" on an already registered machine: the file's details win, blanks keep what is stored. */
class EquipmentImportMergeTest {

	private static Map<String, Object> stored() {
		Map<String, Object> now = new HashMap<>();
		now.put("clientId", 1L);
		now.put("siteId", null);
		now.put("make", "Siemens");
		now.put("model", "Cios Fusion");
		now.put("aerbEquipmentId", "G-XR-104331");
		now.put("aerbStatus", "LICENCE");
		now.put("licenceRegNo", "TN/LIC/1001");
		now.put("tubeSerial", "TB-771");
		now.put("maxKvp", new BigDecimal("110"));
		now.put("maxMa", new BigDecimal("24"));
		now.put("room", "OT 2");
		now.put("installationDate", "2019-04-01");
		now.put("lastQaDate", "2024-12-01");
		now.put("qaFrequencyMonths", 24);
		now.put("status", "IN_SERVICE");
		return now;
	}

	@Test
	void fileValuesWinAndBlanksKeepWhatIsStored() {
		EquipmentForm form = EquipmentImportService.merged(stored(), Map.of("room", "OT 3", "tube", "TB-771A"), "C_ARM", "CF-20391");
		assertThat(form.room()).isEqualTo("OT 3");
		assertThat(form.tubeSerial()).isEqualTo("TB-771A");
		assertThat(form.clientId()).isEqualTo(1L);
		assertThat(form.make()).isEqualTo("Siemens");
		assertThat(form.aerbEquipmentId()).isEqualTo("G-XR-104331");
		assertThat(form.aerbStatus()).isEqualTo("LICENCE");
		assertThat(form.licenceRegNo()).isEqualTo("TN/LIC/1001");
		assertThat(form.maxKvp()).isEqualByComparingTo("110");
		assertThat(form.installationDate()).hasToString("2019-04-01");
		assertThat(form.qaFrequencyMonths()).isEqualTo(24);
		assertThat(form.status()).isEqualTo("IN_SERVICE");
	}

	@Test
	void wordsInTheFileAreReadLikeANewRow() {
		EquipmentForm form = EquipmentImportService.merged(stored(),
				Map.of("status", "Not working", "kvp", "120", "installationDate", "14-06-2021"), "C_ARM", "CF-20391");
		assertThat(form.status()).isEqualTo("UNDER_REPAIR");
		assertThat(form.maxKvp()).isEqualByComparingTo("120");
		assertThat(form.installationDate()).hasToString("2021-06-14");
	}
}
