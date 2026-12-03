package com.becq.qamanager.crm.equipment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

class ImportMapperTest {

	@ParameterizedTest
	@CsvSource({ "Mammo,MAMMOGRAPHY", "C arm,C_ARM", "C-Arm,C_ARM", "Intra oral,IOPA", "Dental X-ray,IOPA", "OPG,OPG",
			"Cath Lab,CATH_LAB", "Mobile DR,MOBILE_PORTABLE_RADIOGRAPHY", "X-Ray,FIXED_RADIOGRAPHY", "DEXA,BMD",
			"CBCT,CBCT", "Fixed Radiography,FIXED_RADIOGRAPHY" })
	void understandsModalitySpellings(String text, String code) {
		assertThat(ImportMapper.modality(text)).isEqualTo(code);
	}

	@ParameterizedTest
	@CsvSource({ "DR,FIXED_RADIOGRAPHY", "CR system,FIXED_RADIOGRAPHY", "Cone beam CT,CBCT", "Panoramic,OPG",
			"Bone Densitometer,BMD" })
	void understandsOtherSpellings(String text, String code) {
		assertThat(ImportMapper.modality(text)).isEqualTo(code);
	}

	@Test
	void refusesUnknownModality() {
		assertThatThrownBy(() -> ImportMapper.modality("Ultrasound"))
			.hasMessage("\"Ultrasound\" is not one of the 9 modalities");
		assertThatThrownBy(() -> ImportMapper.modality(" ")).hasMessage("Modality is missing");
	}

	@ParameterizedTest
	@ValueSource(strings = { "2026-11-22", "22/11/2026", "22-11-2026", "22.11.2026", "22 Nov 2026", "22-Nov-2026",
			"22/11/26", "22-Nov-26", "22-11-26", "2026/11/22", "22 November 2026", "22-November-2026" })
	void understandsDateSpellings(String text) {
		assertThat(ImportMapper.date(text, "Last QA date")).isEqualTo(LocalDate.of(2026, 11, 22));
	}

	@Test
	void refusesImpossibleDates() {
		assertThatThrownBy(() -> ImportMapper.date("31/02/2026", "Last QA date")).hasMessageContaining("31/02/2026");
		assertThat(ImportMapper.date("", "Last QA date")).isNull();
	}

	@Test
	void headersAreLoose() {
		Map<String, String> fields = ImportMapper.fields(Map.of("Client Name", "KG Hospital", "Serial. No", "CF-1",
				"Equipment_Type", "C arm", "Reg-No", "AERB/1", "Date of QA", "22/11/2026", "Colour", "blue"));
		assertThat(fields).containsOnly(Map.entry("client", "KG Hospital"), Map.entry("serial", "CF-1"),
				Map.entry("modality", "C arm"), Map.entry("licence", "AERB/1"), Map.entry("lastQa", "22/11/2026"));
	}

	/** Sl. No. numbers the rows of a sheet; it is never the machine's serial number. */
	@ParameterizedTest
	@ValueSource(strings = { "Sl. No.", "Sr. No", "S.No", "Sl No" })
	void rowNumberColumnIsNotTheSerial(String header) {
		Map<String, String> row = new LinkedHashMap<>();
		row.put(header, "1");
		row.put("Serial No", "CF-20391");
		assertThat(ImportMapper.fields(row)).containsEntry("serial", "CF-20391");

		Map<String, String> onlyRowNumber = ImportMapper.fields(Map.of(header, "1"));
		assertThatThrownBy(() -> ImportMapper.serial(onlyRowNumber)).hasMessage("Serial number is missing");
	}

	@ParameterizedTest
	@ValueSource(strings = { "Serial", "Serial No.", "Serial Number", "Machine Serial", "Machine Serial No",
			"Equipment Serial", "Equipment Serial No" })
	void serialHeaders(String header) {
		assertThat(ImportMapper.fields(Map.of(header, "CF-1"))).containsEntry("serial", "CF-1");
	}

	@Test
	void clientTypeColumnIsNotTheModality() {
		Map<String, String> row = new LinkedHashMap<>();
		row.put("Client", "KG Hospital");
		row.put("Type", "Hospital");
		row.put("Equipment", "C-Arm");
		row.put("Serial No", "CF-1");
		assertThat(ImportMapper.fields(row)).containsEntry("modality", "C-Arm");
	}

	@ParameterizedTest
	@ValueSource(strings = { "Modality", "Equipment", "Equipment Type", "Machine", "Machine Type" })
	void modalityHeaders(String header) {
		assertThat(ImportMapper.fields(Map.of(header, "OPG"))).containsEntry("modality", "OPG");
	}

	@ParameterizedTest
	@CsvSource({ "Not working,UNDER_REPAIR", "Out of service,UNDER_REPAIR", "Not in service,UNDER_REPAIR",
			"Breakdown,UNDER_REPAIR", "Under repair,UNDER_REPAIR", "Repair,UNDER_REPAIR", "Working,IN_SERVICE",
			"In service,IN_SERVICE", "Active,IN_SERVICE", "In Service,IN_SERVICE" })
	void understandsStatusSpellings(String text, String status) {
		assertThat(ImportMapper.status(text)).isEqualTo(status);
	}

	@ParameterizedTest
	@ValueSource(strings = { "Condemned", "Decommissioned" })
	void decommissionedMachinesAreDecommissionedAfterTheImport(String text) {
		assertThatThrownBy(() -> ImportMapper.status(text)).hasMessageContaining(text)
			.hasMessageContaining("decommission")
			.hasMessageContaining("after the import");
	}

	@ParameterizedTest
	@CsvSource({ "Applied for licence,APPLIED", "Licence applied,APPLIED", "Applied,APPLIED",
			"Application submitted,APPLIED", "Licence,LICENCE", "License,LICENCE", "Licensed,LICENCE",
			"Registered,REGISTRATION", "Registration,REGISTRATION", "Not applied,NOT_YET_APPLIED", "NA,NOT_YET_APPLIED",
			"N/A,NOT_YET_APPLIED", "-,NOT_YET_APPLIED", "Nil,NOT_YET_APPLIED" })
	void understandsAerbStatusSpellings(String text, String status) {
		assertThat(ImportMapper.aerbStatus(text, false)).isEqualTo(status);
	}

	@Test
	void serialIsRequired() {
		assertThatThrownBy(() -> ImportMapper.serial(Map.of())).hasMessage("Serial number is missing");
	}
}
