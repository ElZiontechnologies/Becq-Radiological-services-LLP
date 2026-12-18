package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.equipment.EquipmentForm;
import com.becq.qamanager.crm.equipment.EquipmentImportService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

class EquipmentModuleTest extends CrmIntegrationTest {

	@Autowired
	EquipmentImportService imports;

	@Autowired
	JsonMapper json;

	/** The request body mapper refuses 1.5 for a whole number instead of saving 1. */
	@Test
	void fractionsAreNotCutToWholeNumbers() {
		assertThat(json.readValue("{\"qaFrequencyMonths\": 24, \"clientId\": 3}", EquipmentForm.class).qaFrequencyMonths())
			.isEqualTo(24);
		assertThatThrownBy(() -> json.readValue("{\"qaFrequencyMonths\": 1.5}", EquipmentForm.class))
			.isInstanceOf(JacksonException.class);
		assertThatThrownBy(() -> json.readValue("{\"clientId\": 2.7}", EquipmentForm.class))
			.isInstanceOf(JacksonException.class);
	}

	@Test
	void nextDueIsComputedOnSave() {
		long id = machine(client("KG Hospital"), "CF-20391", "2026-11-22");
		assertThat(equipment.get(id)).containsEntry("nextDueDate", "2028-11-21").containsEntry("dueStatus", "VALID");
	}

	/** Today is 29 Nov 2026 and "due soon" is 60 days. */
	@ParameterizedTest
	@CsvSource({ "2024-11-22, 2026-11-21, OVERDUE, -8", "2024-11-29, 2026-11-28, OVERDUE, -1",
			"2024-11-30, 2026-11-29, DUE_SOON, 0", "2025-01-16, 2027-01-15, DUE_SOON, 47",
			"2025-01-29, 2027-01-28, DUE_SOON, 60", "2025-01-30, 2027-01-29, VALID, 61",
			"2026-08-31, 2028-08-30, VALID, 640", "2024-02-29, 2026-02-27, OVERDUE, -275", ", , NO_QA, " })
	void dueStatusOnEveryBoundary(String lastQa, String due, String status, Integer daysLeft) {
		Map<String, Object> row = equipment.get(machine(client("KG Hospital"), "S1", lastQa));
		assertThat(row).containsEntry("nextDueDate", due)
			.containsEntry("dueStatus", status)
			.containsEntry("daysLeft", daysLeft);
	}

	@Test
	void sameSerialAndModalityIsRefusedHoweverItIsWritten() {
		long client = client("KG Hospital");
		machine(client, "CF-20391", null);
		ApiException ex = refused(() -> machine(client, "cf 20391", null));
		assertThat(ex.status()).isEqualTo(HttpStatus.CONFLICT);
		assertThat(ex.field()).isEqualTo("serialNo");
		equipment.create(machineForm(client, "OPG", "CF 20391", null), admin);
	}

	@Test
	void licenceNumberIsRequiredWhenLicensed() {
		long client = client("KG Hospital");
		for (String status : List.of("LICENCE", "REGISTRATION")) {
			EquipmentForm form = new EquipmentForm(client, null, "C_ARM", null, null, "L1", null, status, null, null,
					new BigDecimal("110"), null, null, null, null, null, null, 24, null);
			assertThat(refused(() -> equipment.create(form, admin)).field()).isEqualTo("licenceRegNo");
		}
	}

	@Test
	void lastQaIsKeptOnUpdateAndFutureDatesAreRefused() {
		long client = client("KG Hospital");
		long id = machine(client, "A1", "2025-01-01");
		equipment.update(id, machineForm(client, "C_ARM", "A1", "2026-11-01"), admin);
		assertThat(equipment.get(id)).containsEntry("lastQaDate", "2025-01-01").containsEntry("nextDueDate", "2026-12-31");
		assertThat(refused(() -> machine(client, "A2", "2026-11-30")).field()).isEqualTo("lastQaDate");
	}

	@Test
	void theDueDateFollowsTheSettingsFrequencyNotTheForm() {
		long client = client("KG Hospital");
		long id = machine(client, "A1", "2025-01-01");
		equipment.update(id, new EquipmentForm(client, null, "C_ARM", null, null, "A1", null, null, null, null, null, null,
				null, null, null, null, null, 12, null), admin);
		assertThat(equipment.get(id)).containsEntry("qaFrequencyMonths", 24).containsEntry("nextDueDate", "2026-12-31");
	}

	@Test
	void aNewQaResultUsesTheSettingsFrequencyOfThatTime() {
		long client = client("KG Hospital");
		long id = machine(client, "A1", "2025-01-01");
		jdbc.sql("UPDATE app_setting SET value = '12' WHERE key = 'qa_frequency_months'").update();
		try {
			equipment.applyQaResult(id, LocalDate.parse("2025-06-01"), "PASS", admin);
			assertThat(equipment.get(id)).containsEntry("qaFrequencyMonths", 12).containsEntry("lastQaDate", "2025-06-01")
				.containsEntry("nextDueDate", "2026-05-31");
		}
		finally {
			jdbc.sql("UPDATE app_setting SET value = '24' WHERE key = 'qa_frequency_months'").update();
		}
	}

	@Test
	void aQaResultCanUseTheMonthsOfTheSrf() {
		long client = client("KG Hospital");
		long id = machine(client, "A1", "2025-01-01");
		equipment.applyQaResult(id, LocalDate.parse("2025-06-01"), "PASS", admin, 36);
		assertThat(equipment.get(id)).containsEntry("qaFrequencyMonths", 36).containsEntry("nextDueDate", "2028-05-31");
	}

	@Test
	void aQaFrequencyIsReadInMonthsOrYears() {
		assertThat(com.becq.qamanager.crm.equipment.DueCalculator.monthsOf("24 Months")).hasValue(24);
		assertThat(com.becq.qamanager.crm.equipment.DueCalculator.monthsOf(" 2 years ")).hasValue(24);
		assertThat(com.becq.qamanager.crm.equipment.DueCalculator.monthsOf("1 Year")).hasValue(12);
		assertThat(com.becq.qamanager.crm.equipment.DueCalculator.monthsOf("5 Years")).hasValue(60);
		assertThat(com.becq.qamanager.crm.equipment.DueCalculator.monthsOf("6 Years")).isEmpty();
		assertThat(com.becq.qamanager.crm.equipment.DueCalculator.monthsOf("0 Months")).isEmpty();
		assertThat(com.becq.qamanager.crm.equipment.DueCalculator.monthsOf("soon")).isEmpty();
		assertThat(com.becq.qamanager.crm.equipment.DueCalculator.monthsOf(null)).isEmpty();
	}

	@Test
	void tubeChangeIsRemembered() {
		long client = client("KG Hospital");
		long id = equipment.create(machineForm(client, "C_ARM", "A1", null, "T-1", "IN_SERVICE"), admin);
		equipment.update(id, machineForm(client, "C_ARM", "A1", null, "T-1", "UNDER_REPAIR"), admin);
		equipment.update(id, machineForm(client, "C_ARM", "A1", null, "T-2", "IN_SERVICE"), admin);
		@SuppressWarnings("unchecked")
		List<Map<String, Object>> tubes = (List<Map<String, Object>>) equipment.history(id).get("tubes");
		assertThat(tubes).hasSize(1);
		assertThat(tubes.getFirst()).containsEntry("oldTubeSerial", "T-1").containsEntry("newTubeSerial", "T-2");
	}

	@Test
	void decommissionedMachinesLeaveDueListsAndRequests() {
		long client = client("KG Hospital");
		long id = machine(client, "A1", "2024-01-01");
		assertThat(refused(() -> equipment.decommission(id, "old", TODAY, admin)).field()).isEqualTo("reason");
		assertThat(refused(() -> equipment.decommission(id, "Sold to dealer", null, admin)).field()).isEqualTo("date");
		equipment.decommission(id, "Sold to dealer", TODAY, admin);
		assertThat(equipment.get(id)).containsEntry("dueStatus", "HIDDEN");
		assertThat(items(equipment.due(null, null, null, null, null))).isEmpty();
		assertThat(refused(() -> request(client, id))).hasMessageContaining("decommissioned");
		equipment.recommission(id, admin);
		assertThat(items(equipment.due("OVERDUE", null, null, null, null))).hasSize(1);
	}

	@Test
	void dueListsPutUntestedThenOldestFirst() {
		long client = client("KG Hospital");
		long soon = machine(client, "SOON", "2025-01-16");
		long overdue = machine(client, "LATE", "2024-11-22");
		long none = machine(client, "NONE", null);
		machine(client, "FINE", "2026-11-22");
		assertThat(items(equipment.due(null, null, null, null, null))).extracting(row -> row.get("id"))
			.containsExactly(none, overdue, soon);
		assertThat(items(equipment.due("OVERDUE", null, null, null, null)).getFirst()).containsEntry("daysLeft", -8);
		assertThat(items(equipment.due("DUE_SOON", null, null, null, null)).getFirst()).containsEntry("daysLeft", 47);
		assertThat(items(equipment.due("NO_QA", "OPG", null, null, null))).isEmpty();
		assertThat(items(equipment.due(null, null, "2027-01", null, null))).extracting(row -> row.get("id")).containsExactly(soon);
		assertThat(refused(() -> equipment.due("ALL", null, null, null, null)).field()).isEqualTo("bucket");
		assertThat(refused(() -> equipment.due(null, null, "Jan", null, null)).field()).isEqualTo("month");
	}

	@Test
	@SuppressWarnings("unchecked")
	void dueMonthsCountTwelveMonthsAndOverdueApart() {
		long client = client("KG Hospital");
		machine(client, "SOON", "2025-01-16");
		machine(client, "LATE", "2024-11-22");
		machine(client, "NONE", null);
		Map<String, Object> result = equipment.dueMonths(null);
		List<Map<String, Object>> months = (List<Map<String, Object>>) result.get("months");
		assertThat(months).hasSize(12);
		assertThat(months.getFirst()).containsEntry("month", "2026-11").containsEntry("count", 0L);
		assertThat(months.get(2)).containsEntry("month", "2027-01").containsEntry("count", 1L);
		assertThat(result).containsEntry("overdue", 1L).containsEntry("dueSoon", 1L).containsEntry("noQa", 1L);
	}

	/** Today is 29 Nov 2026, so the skyline ends on 28 Nov 2027. */
	@Test
	@SuppressWarnings("unchecked")
	void dueByDayCountsOneYearFromToday() {
		long kg = client("KG Hospital");
		long apollo = client("Apollo Scans");
		machine(kg, "TODAY", "2024-11-30");
		machine(kg, "LAST", "2025-11-29");
		machine(kg, "BEYOND", "2025-11-30");
		machine(kg, "LATE", "2024-11-22");
		machine(kg, "NONE", null);
		equipment.decommission(machine(kg, "GONE", "2024-11-30"), "Sold to dealer", TODAY, admin);
		machine(kg, "PAIR1", "2025-06-13");
		machine(apollo, "PAIR2", "2025-06-13");
		equipment.create(machineForm(apollo, "OPG", "OPG1", "2025-06-13"), admin);

		Map<String, Object> all = equipment.dueByDay(" ");
		assertThat(all).containsEntry("today", "2026-11-29").containsEntry("overdue", 1L).containsEntry("noQa", 1L);
		List<Map<String, Object>> days = (List<Map<String, Object>>) all.get("days");
		assertThat(days).extracting(row -> row.get("date")).containsExactly("2026-11-29", "2027-06-12", "2027-11-28");
		assertThat(days).extracting(row -> row.get("count")).containsExactly(1L, 3L, 1L);
		assertThat(days.get(1)).containsEntry("clients", "Apollo Scans|KG Hospital");

		Map<String, Object> opg = equipment.dueByDay("OPG");
		assertThat(opg).containsEntry("overdue", 0L).containsEntry("noQa", 0L);
		assertThat((List<Map<String, Object>>) opg.get("days")).extracting(row -> row.get("count")).containsExactly(1L);

		// Clicking a day lists exactly the machines that were counted.
		for (Map<String, Object> day : days) {
			LocalDate date = LocalDate.parse((String) day.get("date"));
			assertThat(items(equipment.due(null, null, null, date, null))).hasSize(((Long) day.get("count")).intValue())
				.allSatisfy(row -> assertThat(row).containsEntry("nextDueDate", date.toString()));
		}
		clients.deactivate(apollo, "Scan centre closed", admin);
		assertThat((List<Map<String, Object>>) equipment.dueByDay(null).get("days")).extracting(row -> row.get("count"))
			.containsExactly(1L, 1L, 1L);
	}

	@Test
	void inactiveClientsLeaveDueLists() {
		long client = client("KG Hospital");
		machine(client, "LATE", "2024-11-22");
		clients.deactivate(client, "Hospital closed", admin);
		assertThat(items(equipment.due(null, null, null, null, null))).isEmpty();
		assertThat(equipment.dueMonths(null)).containsEntry("overdue", 0L);
	}

	@Test
	@SuppressWarnings("unchecked")
	void underRepairMachinesAreNotBundled() {
		long client = client("KG Hospital");
		long first = machine(client, "A1", null);
		equipment.create(machineForm(client, "C_ARM", "B1", "2024-12-10", null, "UNDER_REPAIR"), admin);
		long second = machine(client, "C1", null);
		List<Map<String, Object>> bundled = (List<Map<String, Object>>) equipment.bundles(30, client).getFirst().get("machines");
		assertThat(bundled).extracting(row -> row.get("id")).containsExactly(first, second);
	}

	@Test
	void installationComesBeforeTheLastQa() {
		long client = client("KG Hospital");
		EquipmentForm form = new EquipmentForm(client, null, "C_ARM", null, null, "A1", null, null, null, null, null, null,
				null, null, null, LocalDate.of(2025, 6, 1), LocalDate.of(2025, 1, 1), 24, null);
		assertThat(refused(() -> equipment.create(form, admin)).field()).isEqualTo("installationDate");
		long id = machine(client, "A2", "2025-01-01");
		EquipmentForm update = new EquipmentForm(client, null, "C_ARM", null, null, "A2", null, null, null, null, null, null,
				null, null, null, LocalDate.of(2025, 6, 1), null, 24, null);
		assertThat(refused(() -> equipment.update(id, update, admin)).field()).isEqualTo("installationDate");
	}

	@Test
	void longListsComeInPagesOfFifty() {
		long client = client("KG Hospital");
		for (int i = 1; i <= 51; i++) {
			machine(client, "P" + i, null);
		}
		Map<String, Object> second = equipment.list(client, null, null, null, 2);
		assertThat(items(second)).hasSize(1);
		assertThat(second).containsEntry("total", 51L).containsEntry("page", 2).containsEntry("pageSize", 50);
		assertThat(items(equipment.list(client, null, null, null, null))).hasSize(51);
		assertThat(items(equipment.due("NO_QA", null, null, null, 1))).hasSize(50);
		assertThat(equipment.due("NO_QA", null, null, null, 3)).containsEntry("total", 51L);
	}

	@Test
	@SuppressWarnings("unchecked")
	void dueCountsFollowTheModality() {
		long client = client("KG Hospital");
		machine(client, "A1", "2025-01-10");
		machine(client, "A2", null);
		equipment.create(machineForm(client, "OPG", "B1", "2025-01-10"), admin);
		Map<String, Object> opg = equipment.dueMonths("OPG");
		assertThat(opg).containsEntry("noQa", 0L);
		assertThat((List<Map<String, Object>>) opg.get("months")).filteredOn(m -> "2027-01".equals(m.get("month")))
			.singleElement()
			.satisfies(m -> assertThat(m).containsEntry("count", 1L));
		assertThat(equipment.dueMonths(null)).containsEntry("noQa", 1L);
	}

	/** The register shows the hospital's eLORA sheet columns on every machine row. */
	@Test
	void registerRowsCarryTheHospitalDetails() {
		long client = client("KG Hospital");
		jdbc.sql("""
				UPDATE client SET address = '12 Race Course Road', district = 'Coimbatore', pin = '641018',
				    phone = '9843012345', email = 'kg@example.com', elora_institute_id = 'EL-77', rso_name = 'Dr Rao'
				WHERE id = :id""").param("id", client).update();
		machine(client, "A1", null);
		machine(client, "A2", null);
		List<Map<String, Object>> rows = items(equipment.list(client, null, null, null, 1));
		assertThat(rows).hasSize(2);
		assertThat(rows.getFirst()).containsEntry("clientAddress", "12 Race Course Road")
			.containsEntry("clientDistrict", "Coimbatore")
			.containsEntry("clientState", "Tamil Nadu")
			.containsEntry("clientPin", "641018")
			.containsEntry("rsoName", "Dr Rao")
			.containsEntry("clientPhone", "9843012345")
			.containsEntry("clientEmail", "kg@example.com")
			.containsEntry("eloraInstituteId", "EL-77");
	}

	/** The register goes by client ID; one client's machines stay together, soonest due first. */
	@Test
	void registerIsInClientIdOrder() {
		long first = client("Zeta Hospital");
		long second = client("Alpha Hospital");
		machine(second, "B1", "2025-01-10");
		machine(first, "A1", "2026-01-10");
		machine(second, "B2", "2024-01-10");
		machine(first, "A2", "2024-06-10");
		assertThat(items(equipment.list(null, null, null, null, 1))).extracting(row -> row.get("serialNo"))
			.containsExactly("A2", "A1", "B2", "B1");
	}

	/** Cards: one per hospital in client ID order, each with only its machines that match, soonest due first. */
	@Test
	void cardsGroupMachinesByHospital() {
		long first = client("Zeta Hospital");
		long second = client("Alpha Hospital");
		client("Empty Clinic");
		machine(second, "B1", "2025-01-10");
		machine(first, "A1", "2026-01-10");
		machine(first, "A2", "2024-06-10");
		List<Map<String, Object>> cards = items(equipment.cards(null, null, null, 1));
		assertThat(cards).extracting(card -> card.get("name")).containsExactly("Zeta Hospital", "Alpha Hospital");
		assertThat(cards.getFirst()).containsEntry("clientCode", "CL-0001");
		assertThat(machinesOf(cards.getFirst())).containsExactly("A2", "A1");
		assertThat(equipment.cards(null, null, null, 1)).containsEntry("total", 2L);
		// A search for one serial keeps its hospital and only that machine.
		List<Map<String, Object>> found = items(equipment.cards(null, null, "a1", 1));
		assertThat(found).hasSize(1);
		assertThat(machinesOf(found.getFirst())).containsExactly("A1");
		assertThat(items(equipment.cards("BMD", null, null, 1))).isEmpty();
		// A Client Dashboard folder keeps only the hospitals filed in it, in the cards and in the table.
		jdbc.sql("UPDATE client SET type = 'LAB' WHERE id = :id").param("id", second).update();
		assertThat(items(equipment.cards("LAB", null, null, null, 1))).extracting(card -> card.get("name")).containsExactly("Alpha Hospital");
		assertThat(items(equipment.list(null, "LAB", null, null, null, 1))).extracting(m -> m.get("serialNo")).containsExactly("B1");
		assertThat(items(equipment.list(null, "DENTAL_CLINIC", null, null, null, 1))).isEmpty();
	}

	@SuppressWarnings("unchecked")
	private static List<Object> machinesOf(Map<String, Object> card) {
		return ((List<Map<String, Object>>) card.get("machines")).stream().map(m -> m.get("serialNo")).toList();
	}

	/** Delete asks for the exact serial and never removes a machine with requests or history. */
	@Test
	void deleteNeedsTheSerialAndNoHistory() {
		long client = client("KG Hospital");
		long typo = machine(client, "A1", null);
		long used = machine(client, "B2", null);
		request(client, used);
		assertThat(refused(() -> equipment.delete(typo, "a1", admin)).field()).isEqualTo("confirm");
		assertThat(refused(() -> equipment.delete(typo, "A1", accounts)).status()).isEqualTo(HttpStatus.FORBIDDEN);
		assertThat(refused(() -> equipment.delete(used, "B2", admin))).hasMessageContaining("1 request").hasMessageContaining("Decommission");
		equipment.delete(typo, " A1 ", engineer);
		assertThat(refused(() -> equipment.get(typo)).status()).isEqualTo(HttpStatus.NOT_FOUND);
		assertThat(jdbc.sql("SELECT details ->> 'serialNo' FROM crm_audit WHERE action = 'DELETE' AND entity = 'EQUIPMENT'").query(String.class).single())
			.isEqualTo("A1");
		assertThat(equipment.get(used)).containsEntry("serialNo", "B2");
	}

	@Test
	void bundlesNeedTwoFreeMachines() {
		long client = client("KG Hospital");
		long first = machine(client, "A1", null);
		machine(client, "A2", "2024-12-10");
		machine(client, "A3", "2026-11-01");
		machine(client("Single Hospital"), "B1", null);
		assertThat(equipment.bundles(30, null)).hasSize(1);
		assertThat((List<?>) equipment.bundles(30, null).getFirst().get("machines")).hasSize(2);
		request(client, first);
		assertThat(equipment.bundles(30, null)).isEmpty();
	}

	@Test
	void passMovesTheDueDateAndFailDoesNot() {
		long id = machine(client("KG Hospital"), "A1", "2024-11-01");
		equipment.applyQaResult(id, LocalDate.of(2026, 11, 22), "FAIL", engineer);
		assertThat(equipment.get(id)).containsEntry("lastQaDate", "2024-11-01");
		equipment.applyQaResult(id, LocalDate.of(2026, 11, 22), "PASS", engineer);
		assertThat(equipment.get(id)).containsEntry("lastQaDate", "2026-11-22").containsEntry("nextDueDate", "2028-11-21");
		// An older report authorised later must not pull the date back.
		equipment.applyQaResult(id, LocalDate.of(2025, 11, 22), "PASS", engineer);
		assertThat(equipment.get(id)).containsEntry("lastQaDate", "2026-11-22");
		assertThat(jdbc.sql("SELECT count(*) FROM crm_audit WHERE action = 'QA_RESULT'").query(Long.class).single())
			.isEqualTo(3);
	}

	@Test
	void machineCannotChangeClient() {
		long id = machine(client("KG Hospital"), "A1", null);
		long other = client("Other Hospital");
		assertThat(refused(() -> equipment.update(id, machineForm(other, "C_ARM", "A1", null), admin)).field())
			.isEqualTo("clientId");
	}

	@Test
	void onlyAdminAndEngineerMayEdit() {
		long client = client("KG Hospital");
		for (var user : List.of(accounts, viewer)) {
			assertThat(refused(() -> equipment.create(machineForm(client, "C_ARM", "A1", null), user)).status())
				.isEqualTo(HttpStatus.FORBIDDEN);
			assertThat(refused(() -> imports.importRows(List.of(Map.of("serial", "A1")), true, user)).status())
				.isEqualTo(HttpStatus.FORBIDDEN);
		}
		equipment.create(machineForm(client, "C_ARM", "A1", null), engineer);
	}

	@Test
	@SuppressWarnings("unchecked")
	void aRefusedRowDoesNotReserveItsSerial() {
		client("KG Hospital");
		List<Map<String, String>> rows = List.of(
				Map.of("Hospital", "Nobody", "Equipment Type", "OPG", "Serial No", "O-1"),
				Map.of("Hospital", "CL-0001", "Equipment Type", "OPG", "Serial No", "O-1"),
				Map.of("Hospital", "CL-0001", "Equipment Type", "OPG", "Serial No", "o 1"));
		for (boolean dryRun : List.of(true, false)) {
			Map<String, Object> result = imports.importRows(rows, dryRun, engineer);
			List<Map<String, Object>> results = (List<Map<String, Object>>) result.get("rows");
			assertThat(results.get(0).get("error")).asString().contains("Nobody");
			assertThat(results.get(1)).containsEntry("ok", true);
			assertThat(results.get(2).get("error")).asString().contains("twice");
		}
		assertThat(count("equipment")).isEqualTo(1);
	}

	/** A machine is added without the wrong values it can do without, when the user says so; never without its client. */
	@Test
	@SuppressWarnings("unchecked")
	void importAddsAMachineWithoutItsWrongValuesWhenAsked() {
		client("KG Hospital");
		Map<String, String> row = Map.of("client", "CL-0001", "modality", "OPG", "serial", "O-9", "kvp", "high", "lastQa", "soon", "room", "OT 1");
		Map<String, Object> dry = imports.importRows(List.of(row, Map.of("client", "Nobody", "modality", "OPG", "serial", "O-1", "kvp", "high")),
				true, engineer);
		List<Map<String, Object>> results = (List<Map<String, Object>>) dry.get("rows");
		assertThat(results).extracting(r -> r.get("canAdd")).containsExactly(true, null);
		assertThat((List<String>) results.getFirst().get("notes")).hasSize(2);
		assertThat(count("equipment")).isZero();
		Map<String, String> loose = new java.util.HashMap<>(row);
		loose.put("_mode", "loose");
		assertThat(imports.importRows(List.of(loose), false, engineer)).containsEntry("imported", 1);
		assertThat(count("equipment WHERE room = 'OT 1' AND max_kvp IS NULL AND last_qa_date IS NULL")).isEqualTo(1);
	}

	@Test
	@SuppressWarnings("unchecked")
	void importAsksWhichClientWhenTwoShareTheName() {
		long first = client("Twin Hospital");
		jdbc.sql("UPDATE client SET city = 'Erode' WHERE id = :id").param("id", first).update();
		long second = client("Twin Hospital");
		Map<String, String> row = new java.util.HashMap<>(Map.of("client", "Twin Hospital", "modality", "OPG", "serial", "T-1"));
		Map<String, Object> asked = ((List<Map<String, Object>>) imports.importRows(List.of(row), true, engineer).get("rows")).getFirst();
		assertThat((List<Map<String, Object>>) asked.get("clients")).extracting(c -> c.get("id")).containsExactly(first, second);
		row.put("_client", String.valueOf(second));
		assertThat(imports.importRows(List.of(row), false, engineer)).containsEntry("imported", 1);
		assertThat(count("equipment WHERE client_id = " + second)).isEqualTo(1);
	}

	@Test
	@SuppressWarnings("unchecked")
	void importChecksFirstAndSavesOnlyGoodRows() {
		client("KG Hospital");
		List<Map<String, String>> rows = List.of(
				Map.of("Hospital", "kg hospital", "Equipment Type", "C arm", "Serial No", "CF-1", "QA Date", "22/11/2026"),
				Map.of("Hospital", "CL-0001", "Equipment Type", "Ultrasound", "Serial No", "US-1"),
				Map.of("Hospital", "CL-0001", "Equipment Type", "C-Arm", "Serial No", "cf 1"),
				Map.of("Hospital", "Nobody", "Equipment Type", "OPG", "Serial No", "O-1"),
				Map.of("Hospital", "CL-0001", "Equipment Type", "OPG", "Serial No", "O-2", "AERB status", "Registered"));

		Map<String, Object> check = imports.importRows(rows, true, engineer);
		assertThat(check).containsEntry("valid", 1).containsEntry("invalid", 4).containsEntry("imported", 0);
		assertThat(count("equipment")).isZero();
		assertThat(count("crm_audit WHERE entity = 'EQUIPMENT'")).isZero();

		Map<String, Object> saved = imports.importRows(rows, false, engineer);
		List<Map<String, Object>> results = (List<Map<String, Object>>) saved.get("rows");
		assertThat(saved).containsEntry("imported", 1);
		assertThat(results.get(1).get("error")).isEqualTo("\"Ultrasound\" is not one of the 9 modalities");
		assertThat(results.get(2).get("error")).asString().contains("twice");
		assertThat(results.get(3).get("error")).asString().contains("Nobody");
		assertThat(results.get(4).get("error")).asString().contains("registration number");
		assertThat(count("equipment")).isEqualTo(1);
	}

	/**
	 * A registered serial is a duplicate. "_mode" update fills in the file's details and keeps the rest; a row naming
	 * another client can't update it.
	 */
	@Test
	@SuppressWarnings("unchecked")
	void importOffersToUpdateARegisteredMachine() {
		long kg = client("KG Hospital");
		client("Sri Murugan Scans");
		long id = equipment.create(machineForm(kg, "C_ARM", "CF-20391", null, "TB-771", "IN_SERVICE"), admin);
		List<Map<String, String>> rows = List.of(
				Map.of("client", "CL-0001", "modality", "C-Arm", "serial", "cf 20391", "room", "OT 3", "tube", "TB-771A"),
				Map.of("client", "CL-0002", "modality", "C-Arm", "serial", "CF/20391", "room", "OT 9"));

		Map<String, Object> dry = imports.importRows(rows, true, engineer);
		List<Map<String, Object>> results = (List<Map<String, Object>>) dry.get("rows");
		assertThat(results.get(0)).containsEntry("duplicate", true).doesNotContainKey("updateError");
		assertThat(results.get(1).get("error")).asString().contains("twice");

		Map<String, Object> other = ((List<Map<String, Object>>) imports.importRows(List.of(rows.get(1)), true, engineer).get("rows")).getFirst();
		assertThat(other).containsEntry("duplicate", true);
		assertThat(other.get("updateError")).asString().contains("registered to KG Hospital");

		Map<String, String> update = new java.util.HashMap<>(rows.get(0));
		update.put("_mode", "update");
		assertThat(imports.importRows(List.of(update), false, engineer)).containsEntry("updated", 1).containsEntry("imported", 0);
		Map<String, Object> now = equipment.get(id);
		assertThat(now).containsEntry("room", "OT 3").containsEntry("tubeSerial", "TB-771A").containsEntry("make", "Siemens")
			.containsEntry("model", "Cios").containsEntry("qaFrequencyMonths", 24);
		assertThat(count("equipment")).isEqualTo(1);
	}
}
