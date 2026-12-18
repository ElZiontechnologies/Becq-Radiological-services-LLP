package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.CrmLookupService;
import com.becq.qamanager.crm.service.QaReportHook;
import com.becq.qamanager.crm.service.ClientSrf;
import com.becq.qamanager.crm.service.ServiceImportService;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;

class ServiceModuleTest extends CrmIntegrationTest {

	private static final LocalDate VISIT = LocalDate.of(2026, 12, 3);

	@Autowired
	CrmLookupService lookups;

	@Autowired
	QaReportHook qaReports;

	@Autowired
	ServiceImportService ulrImport;

	@Autowired
	ClientSrf clientSrf;

	@Test
	void eachHospitalKeepsOneSrfNumber() {
		long kg = client("KG Hospital");
		Map<String, Object> first = raise(kg, TODAY, machine(kg, "A1", null));
		assertThat(first).containsEntry("requestNo", "BRS/26/RN/0001");
		// The client list names the machine that needs QA.
		assertThat(clients.list("KG Hospital", null, null, null, null, 1).get("items").toString()).contains("dueMachines", "A1");
		long other = client("Other Hospital");
		assertThat(raise(other, LocalDate.of(2025, 12, 31), machine(other, "B1", null))).containsEntry("requestNo", "BRS/25/RN/0002");
		// Another machine, another year: the same hospital, the same SRF.
		assertThat(raise(kg, LocalDate.of(2025, 6, 1), machine(kg, "A2", null))).containsEntry("requestNo", "BRS/26/RN/0001");
		assertThat(raise(kg, TODAY, machine(kg, "A3", null))).containsEntry("requestNo", "BRS/26/RN/0001");
		assertThat(raise(other, TODAY, machine(other, "B2", null))).containsEntry("requestNo", "BRS/25/RN/0002");
		assertThat(jdbc.sql("SELECT srf_no FROM client WHERE id = :id").param("id", kg).query(String.class).single())
			.isEqualTo("BRS/26/RN/0001");
	}

	@Test
	void concurrentSavesForOneHospitalShareItsSrf() throws Exception {
		long client = client("KG Hospital");
		long other = client("Other Hospital");
		List<Callable<String>> saves = new ArrayList<>();
		for (int i = 0; i < 8; i++) {
			long machine = machine(client, "A" + i, null);
			saves.add(() -> (String) raise(client, TODAY, machine).get("requestNo"));
		}
		long otherMachine = machine(other, "B1", null);
		saves.add(() -> (String) raise(other, TODAY, otherMachine).get("requestNo"));
		List<String> numbers = new ArrayList<>();
		for (Future<String> save : together(saves)) {
			numbers.add(save.get());
		}
		assertThat(numbers).hasSize(9).containsOnly("BRS/26/RN/0001", "BRS/26/RN/0002");
		assertThat(numbers.stream().distinct().count()).isEqualTo(2);
	}

	/** A sheet's "001" becomes our own BRS/26/RN/0001; the year is the sheet's, else that of the request. */
	@Test
	void sheetSrfNumbersTakeOurFormat() {
		Map.ofEntries(Map.entry("001", "BRS/26/RN/0001"), Map.entry("01", "BRS/26/RN/0001"), Map.entry("7", "BRS/26/RN/0007"),
				Map.entry("12.0", "BRS/26/RN/0012"), Map.entry("SRF 001", "BRS/26/RN/0001"), Map.entry("srf-002", "BRS/26/RN/0002"),
				Map.entry("SRF No. 3", "BRS/26/RN/0003"), Map.entry("BR/25/001", "BRS/25/RN/0001"), Map.entry("br\\26\\01", "BRS/26/RN/0001"),
				Map.entry("BRS/26/RN/0012", "BRS/26/RN/0012"), Map.entry("BRS/RN/0004", "BRS/26/RN/0004"), Map.entry("25/001", "BRS/25/RN/0001"),
				Map.entry("001/25", "BRS/25/RN/0001"), Map.entry("SRF/2025/014", "BRS/25/RN/0014"), Map.entry("12345", "BRS/26/RN/12345"),
				Map.entry("OLD-77", "OLD-77"), Map.entry("SRF-NEW-9", "SRF-NEW-9"), Map.entry("0", "0"), Map.entry("12/26", "12/26"))
			.forEach((sheet, ours) -> assertThat(clientSrf.inOurFormat(sheet, LocalDate.of(2026, 3, 1))).as(sheet).isEqualTo(ours));
		ulrImport.importRows(List.of(Map.of("srf", "005", "requestDate", "01/10/2025", "client", "Number Clinic", "city", "Salem",
				"state", "Tamil Nadu", "modality", "OPG", "serial", "SN-F-1")), false, admin);
		assertThat(jdbc.sql("SELECT srf_no FROM client WHERE name = 'Number Clinic'").query(String.class).single()).isEqualTo("BRS/25/RN/0005");
	}

	@Test
	void importedRowsTakeTheHospitalsSrf() {
		long kg = client("KG Hospital");
		raise(kg, TODAY, machine(kg, "A1", null));
		Map<String, Object> imported = ulrImport.importRows(List.of(
				Map.of("srf", "OLD-77", "requestDate", "01/10/2025", "client", "KG Hospital", "modality", "C-Arm",
						"serial", "SN-NEW-1", "ulrNo", "TC9-25-1", "testDate", "05/10/2025"),
				Map.of("srf", "SRF-NEW-9", "requestDate", "01/10/2025", "client", "New Scan Centre", "city", "Madurai", "state", "Tamil Nadu",
						"modality", "OPG", "serial", "SN-NEW-2"),
				Map.of("srf", "SRF-NEW-10", "requestDate", "02/10/2025", "client", "New Scan Centre", "city", "Madurai", "state", "Tamil Nadu",
						"modality", "OPG", "serial", "SN-NEW-3")),
				false, admin);
		assertThat(imported).containsEntry("imported", 3);
		assertThat(jdbc.sql("SELECT DISTINCT request_no FROM service_request WHERE client_id = :id").param("id", kg)
			.query(String.class).list()).containsExactly("BRS/26/RN/0001");
		assertThat(jdbc.sql("""
				SELECT DISTINCT r.request_no FROM service_request r JOIN client c ON c.id = r.client_id
				WHERE c.name = 'New Scan Centre'""").query(String.class).list()).containsExactly("SRF-NEW-9");
		assertThat(jdbc.sql("SELECT count(*) FROM service_request r JOIN client c ON c.id = r.client_id WHERE c.name = 'New Scan Centre'")
			.query(Long.class).single()).isEqualTo(2);
		// A sheet SRF that another hospital holds is refused.
		Map<String, Object> clash = ulrImport.importRows(List.of(Map.of("srf", "SRF-NEW-9", "client", "Third Hospital",
				"city", "Salem", "state", "Tamil Nadu", "modality", "OPG", "serial", "SN-NEW-4")), true, admin);
		assertThat(clash).containsEntry("valid", 0);
	}

	private Map<String, Object> detailsOf(String name) {
		return jdbc.sql("""
				SELECT c.phone, c.email, c.rso_name, c.elora_institute_id, k.name AS contact, k.phone AS contact_phone, k.email AS contact_email
				FROM client c LEFT JOIN client_contact k ON k.client_id = c.id AND k.is_primary
				WHERE c.name = :name""").param("name", name).query().singleRow();
	}

	private static Map<String, String> ulrRow(String client, String city, String serial, Map<String, String> more) {
		Map<String, String> row = new java.util.HashMap<>(Map.of("requestDate", "01/10/2025", "client", client, "city", city,
				"state", "Tamil Nadu", "modality", "OPG", "serial", serial));
		row.putAll(more);
		return row;
	}

	/** A machine gets a new ULR every year: all are kept, and the newest test is the current one whatever the rows' order. */
	@Test
	@SuppressWarnings("unchecked")
	void everyYearsUlrIsKeptAndTheNewestIsCurrent() {
		for (boolean oldFirst : new boolean[] { true, false }) {
			String serial = "SN-Y-" + oldFirst;
			Map<String, String> old = ulrRow("Yearly Hospital", "Salem", serial,
					Map.of("requestDate", "01/10/2024", "testDate", "05/10/2024", "ulrNo", "OLD-" + oldFirst, "recalibration", "05/10/2025"));
			Map<String, String> current = ulrRow("Yearly Hospital", "Salem", serial,
					Map.of("requestDate", "03/10/2025", "testDate", "06/10/2025", "ulrNo", "NEW-" + oldFirst, "recalibration", "06/10/2026"));
			assertThat(ulrImport.importRows(oldFirst ? List.of(old, current) : List.of(current, old), false, admin)).containsEntry("imported", 2);

			long id = jdbc.sql("SELECT id FROM equipment WHERE serial_no = :s").param("s", serial).query(Long.class).single();
			assertThat(jdbc.sql("SELECT next_due_date FROM equipment WHERE id = :id").param("id", id).query(LocalDate.class).single())
				.isEqualTo(LocalDate.of(2026, 10, 5));
			List<Map<String, Object>> register = items(requests.listItems(null, null, null, null, serial.toLowerCase(), null));
			assertThat(register).extracting(r -> r.get("ulrNo")).containsExactlyInAnyOrder("OLD-" + oldFirst, "NEW-" + oldFirst);
			assertThat(register).filteredOn(r -> "RETESTED".equals(r.get("reminder"))).extracting(r -> r.get("ulrNo"))
				.containsExactly("OLD-" + oldFirst);
		}
		// A date that is not whole months after the test is kept as the months before it, and said so.
		Map<String, Object> odd = ulrImport.importRows(List.of(ulrRow("Yearly Hospital", "Salem", "SN-Y-odd",
				Map.of("testDate", "05/10/2025", "ulrNo", "ODD", "recalibration", "20/10/2026"))), false, admin);
		assertThat(odd).containsEntry("imported", 1);
		assertThat(((List<Map<String, Object>>) odd.get("rows")).getFirst().get("notes").toString()).contains("Due 04/10/2026 (12 months");
		Map<String, Object> wrong = ulrImport.importRows(List.of(ulrRow("Yearly Hospital", "Salem", "SN-Y-wrong",
				Map.of("testDate", "05/10/2025", "ulrNo", "WRONG", "recalibration", "05/10/2024"))), true, admin);
		assertThat(((List<Map<String, Object>>) wrong.get("rows")).getFirst()).containsEntry("canAdd", true);
		Map<String, Object> undated = ulrImport.importRows(List.of(Map.of("client", "Yearly Hospital", "city", "Salem", "modality", "OPG",
				"serial", "SN-Y-true", "ulrNo", "UNDATED")), true, admin);
		assertThat(((List<Map<String, Object>>) undated.get("rows")).getFirst().get("notes").toString()).contains("No date in this row");
	}

	/** Two clients of one name: the row waits for the user's choice, unless one of them has the machine. */
	@Test
	@SuppressWarnings("unchecked")
	void aRowForANameTwoClientsShareAsksWhichOne() {
		jdbc.sql("UPDATE client SET city = 'Salem' WHERE id = :id").param("id", client("Twin Hospital")).update();
		jdbc.sql("UPDATE client SET city = 'Erode' WHERE id = :id").param("id", client("Twin Hospital")).update();
		ulrImport.importRows(List.of(ulrRow("Twin Hospital", "Salem", "SN-T-1", Map.of())), false, admin);
		Map<String, String> row = new java.util.HashMap<>(Map.of("requestDate", "02/10/2025", "client", "Twin Hospital", "modality", "OPG",
				"serial", "SN-T-3"));
		Map<String, Object> asked = ((List<Map<String, Object>>) ulrImport.importRows(List.of(row), true, admin).get("rows")).getFirst();
		assertThat(asked).containsEntry("ok", false);
		List<Map<String, Object>> choices = (List<Map<String, Object>>) asked.get("clients");
		assertThat(choices).extracting(c -> c.get("city")).containsExactly("Salem", "Erode");

		row.put("_client", "999999");
		assertThat(ulrImport.importRows(List.of(row), false, admin)).containsEntry("imported", 0);
		row.put("_client", choices.get(1).get("id").toString());
		assertThat(ulrImport.importRows(List.of(row), true, admin)).containsEntry("valid", 1);
		assertThat(ulrImport.importRows(List.of(row), false, admin)).containsEntry("imported", 1);
		assertThat(cityOf("SN-T-3")).isEqualTo("Erode");

		// The machine is already with one of them: nothing to ask.
		Map<String, String> known = Map.of("requestDate", "03/10/2025", "client", "Twin Hospital", "serial", "SN-T-1", "ulrNo", "ULR-T-1");
		assertThat(ulrImport.importRows(List.of(known), false, admin)).containsEntry("imported", 1);
		assertThat(cityOf("SN-T-1")).isEqualTo("Salem");
	}

	private String cityOf(String serial) {
		return jdbc.sql("SELECT c.city FROM equipment e JOIN client c ON c.id = e.client_id WHERE e.serial_no = :serial")
			.param("serial", serial).query(String.class).single();
	}

	@Test
	@SuppressWarnings("unchecked")
	void aSheetsClientDetailsAreFilledIn() {
		Map<String, String> details = Map.of("rso", "Dr Priya", "elora", "TN-T0001", "email", "office@a.example", "phone", "9000000009",
				"contact", "Ravi", "contactPhone", "9000000001", "contactEmail", "ravi@a.example");
		Map<String, Object> done = ulrImport.importRows(List.of(ulrRow("Detail Hospital", "Salem", "SN-D-1", details),
				// The next machine's row says something else: what is already there stays.
				ulrRow("Detail Hospital", "Salem", "SN-D-2", Map.of("rso", "Dr Other"))), false, admin);
		assertThat(done).containsEntry("imported", 2);
		assertThat(detailsOf("Detail Hospital")).containsEntry("rso_name", "Dr Priya").containsEntry("elora_institute_id", "TN-T0001")
			.containsEntry("email", "office@a.example").containsEntry("phone", "9000000009").containsEntry("contact", "Ravi")
			.containsEntry("contact_phone", "9000000001").containsEntry("contact_email", "ravi@a.example");

		// A hospital imported before without them gets them now, and a wrong value never stops the row.
		ulrImport.importRows(List.of(ulrRow("Bare Hospital", "Salem", "SN-D-3", Map.of())), false, admin);
		assertThat(detailsOf("Bare Hospital")).containsEntry("rso_name", null);
		Map<String, Object> again = ulrImport.importRows(List.of(ulrRow("Bare Hospital", "Salem", "SN-D-4",
				Map.of("rso", "Dr Kumar", "email", "not-an-email"))), false, admin);
		assertThat(again).containsEntry("imported", 1);
		assertThat(((List<Map<String, Object>>) again.get("rows")).getFirst().get("notes").toString()).contains("not-an-email");
		assertThat(detailsOf("Bare Hospital")).containsEntry("rso_name", "Dr Kumar").containsEntry("email", null);

		// A check alone saves nothing, and a branch in another city does not get this one's details.
		ulrImport.importRows(List.of(ulrRow("Bare Hospital", "Salem", "SN-D-5", Map.of("elora", "TN-X"))), true, admin);
		ulrImport.importRows(List.of(ulrRow("Bare Hospital", "Erode", "SN-D-6", Map.of("elora", "TN-Y"))), false, admin);
		assertThat(detailsOf("Bare Hospital")).containsEntry("elora_institute_id", null);
	}

	@Test
	@SuppressWarnings("unchecked")
	void aNewClientFromASheetNeedsAHospitalFolder() {
		// There are no built-in folders: without one called Hospital the sheet's new client has nowhere to go.
		jdbc.sql("UPDATE client_folder SET name = 'Hospitals' WHERE code = 'HOSPITAL'").update();
		try {
			Map<String, Object> checked = ulrImport.importRows(List.of(Map.of("srf", "SRF-NEW-11", "client", "Fresh Clinic",
					"city", "Salem", "state", "Tamil Nadu", "modality", "OPG", "serial", "SN-NEW-5")), true, admin);
			assertThat(checked).containsEntry("valid", 0);
			assertThat((String) ((List<Map<String, Object>>) checked.get("rows")).getFirst().get("error"))
				.contains("no Hospital folder");
		}
		finally {
			jdbc.sql("UPDATE client_folder SET name = 'Hospital' WHERE code = 'HOSPITAL'").update();
		}
	}

	@Test
	void twoUsersCannotBookTheSameMachineAtOnce() throws Exception {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		Callable<Boolean> save = () -> {
			try {
				raise(client, TODAY, machine);
				return true;
			}
			catch (ApiException ex) {
				assertThat(ex.status()).isEqualTo(HttpStatus.CONFLICT);
				return false;
			}
		};
		int saved = 0;
		for (Future<Boolean> result : together(List.of(save, save, save, save))) {
			saved += result.get() ? 1 : 0;
		}
		assertThat(saved).isEqualTo(1);
		assertThat(count("service_request")).isEqualTo(1);
	}

	private static <T> List<Future<T>> together(List<Callable<T>> calls) {
		CountDownLatch start = new CountDownLatch(1);
		try (ExecutorService pool = Executors.newFixedThreadPool(calls.size())) {
			List<Future<T>> results = new ArrayList<>();
			for (Callable<T> call : calls) {
				results.add(pool.submit(() -> {
					start.await();
					return call.call();
				}));
			}
			start.countDown();
			return results;
		}
	}

	@Test
	void openRequestBlocksTheSameServiceOnly() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long id = request(client, machine);
		ApiException ex = refused(() -> request(client, machine));
		assertThat(ex.status()).isEqualTo(HttpStatus.CONFLICT);
		assertThat(ex).hasMessageContaining("A1").hasMessageContaining("BRS/26/RN/0001");
		jdbc.sql("UPDATE service_request_item SET service_type = 'RADIATION_SURVEY' WHERE request_id = :id").param("id", id).update();
		long next = request(client, machine);
		requests.cancel(next, "Client asked to postpone", admin);
		request(client, machine);
	}

	@Test
	void machinesMustBelongToTheClient() {
		long client = client("KG Hospital");
		long foreign = machine(client("Other Hospital"), "B1", null);
		assertThat(refused(() -> request(client, foreign)).field()).isEqualTo("items");
		assertThat(refused(() -> request(client)).field()).isEqualTo("items");
		assertThat(refused(() -> request(client, 999_999))).hasMessageContaining("no longer exists");
	}

	@Test
	void hooksTakeARequestToCompletedAndMoveTheDueDate() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", "2024-11-22");
		long id = request(client, machine);
		assertThat(requestStatus(id)).isEqualTo("NEW");

		requests.markScheduled(id, VISIT, "Ravi", admin);
		assertThat(requests.get(id)).containsEntry("status", "SCHEDULED")
			.containsEntry("visitDate", "2026-12-03")
			.containsEntry("engineer", "Ravi");

		requests.markItemInProgress(id, machine, engineer);
		assertThat(requestStatus(id)).isEqualTo("IN_PROGRESS");

		requests.markItemReportIssued(id, machine, "TC1234", TODAY, engineer);
		equipment.applyQaResult(machine, LocalDate.of(2026, 11, 22), "PASS", engineer);
		assertThat(requestStatus(id)).isEqualTo("COMPLETED");
		assertThat(requests.get(id).get("completedAt")).isNotNull();
		assertThat(equipment.get(machine)).containsEntry("nextDueDate", "2028-11-21");

		assertThat(requests.activity(id)).filteredOn(row -> row.get("action").equals("STATUS"))
			.extracting(row -> row.get("from") + ">" + row.get("to"))
			.containsExactly("IN_PROGRESS>COMPLETED", "SCHEDULED>IN_PROGRESS", "NEW>SCHEDULED");
		@SuppressWarnings("unchecked")
		List<Map<String, Object>> tests = (List<Map<String, Object>>) equipment.history(machine).get("tests");
		assertThat(tests.getFirst()).containsEntry("ulrNo", "TC1234").containsEntry("engineer", "Ravi");
	}

	@Test
	void schedulerCanRemoveAVisit() {
		long client = client("KG Hospital");
		long id = request(client, machine(client, "A1", null));
		assertThat(refused(() -> requests.markUnscheduled(id, admin)).status()).isEqualTo(HttpStatus.CONFLICT);
		requests.markScheduled(id, VISIT, "Ravi", admin);
		assertThat(refused(() -> requests.markScheduled(id, VISIT, "Ravi", admin)).status()).isEqualTo(HttpStatus.CONFLICT);
		requests.markUnscheduled(id, admin);
		assertThat(requests.get(id)).containsEntry("status", "NEW").containsEntry("visitDate", null);
	}

	@Test
	void notTestedCountsAsDone() {
		long client = client("KG Hospital");
		long first = machine(client, "A1", null);
		long second = machine(client, "A2", null);
		long id = request(client, first, second);
		assertThat(refused(() -> requests.markNotTested(id, itemId(id, 0), " ", admin)).field()).isEqualTo("reason");
		requests.markItemReportIssued(id, first, "TC1", TODAY, engineer);
		assertThat(requestStatus(id)).isEqualTo("IN_PROGRESS");
		requests.markNotTested(id, itemId(id, 1), "Under repair", admin);
		assertThat(requestStatus(id)).isEqualTo("COMPLETED");
		assertThat(refused(() -> requests.markNotTested(id, itemId(id, 1), "Again", admin)).status())
			.isEqualTo(HttpStatus.CONFLICT);
	}

	/** Decision D1: nothing tested is not a finished job, so the request is cancelled with the reasons. */
	@Test
	void requestWithNothingTestedIsCancelled() {
		long client = client("KG Hospital");
		long id = request(client, machine(client, "A1", null), machine(client, "A2", null));
		requests.markNotTested(id, itemId(id, 0), "Room locked", admin);
		assertThat(requestStatus(id)).isEqualTo("NEW");
		requests.markNotTested(id, itemId(id, 1), "Under repair", admin);
		assertThat(requests.get(id)).containsEntry("status", "CANCELLED")
			.containsEntry("cancelReason", "All machines not tested: Room locked; Under repair");
		assertThat(requests.activity(id)).filteredOn(row -> "STATUS".equals(row.get("action")))
			.extracting(row -> row.get("to"))
			.containsExactly("CANCELLED");
	}

	@Test
	void hooksUseTheQaTestUnlessAServiceIsNamed() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long id = request(client, machine);
		jdbc.sql("INSERT INTO service_request_item (request_id, equipment_id, service_type) VALUES (:id, :machine, 'RADIATION_SURVEY')")
			.param("id", id).param("machine", machine).update();
		requests.markItemReportIssued(id, machine, "TC1", TODAY, engineer);
		assertThat(requestStatus(id)).isEqualTo("IN_PROGRESS");
		requests.markItemReportIssued(id, machine, "RADIATION_SURVEY", "TC2", TODAY, engineer);
		assertThat(requestStatus(id)).isEqualTo("COMPLETED");
	}

	/** Only unfinished items hold a machine: one marked Not tested or reported is free for its next visit. */
	@Test
	@SuppressWarnings("unchecked")
	void finishedMachinesAreFreeForANewRequest() {
		long client = client("KG Hospital");
		long pending = machine(client, "A1", null);
		long untested = machine(client, "B1", "2024-12-10");
		long reported = machine(client, "C1", null);
		long id = request(client, pending, untested, reported);
		requests.markNotTested(id, itemId(id, 1), "Room locked", admin);
		requests.markItemReportIssued(id, reported, "TC1", TODAY, engineer);
		assertThat(requestStatus(id)).isEqualTo("IN_PROGRESS");

		assertThat(equipment.get(untested)).containsEntry("openRequestId", null);
		assertThat(equipment.get(pending)).containsEntry("openRequestId", id);
		List<Map<String, Object>> bundled = (List<Map<String, Object>>) equipment.bundles(30, client).getFirst().get("machines");
		assertThat(bundled).extracting(row -> row.get("id")).containsExactlyInAnyOrder(untested, reported);
		assertThat(raise(client, TODAY, untested)).containsKey("requestNo");
		assertThat(raise(client, TODAY, reported)).containsKey("requestNo");
		assertThat(refused(() -> request(client, pending)).status()).isEqualTo(HttpStatus.CONFLICT);
	}

	/** Decision D2: a decommissioned machine can't be tested, so its open items become Not tested. */
	@Test
	@SuppressWarnings("unchecked")
	void decommissioningClosesTheMachinesOpenItems() {
		long client = client("KG Hospital");
		long tested = machine(client, "A1", null);
		long scrapped = machine(client, "A2", null);
		long id = request(client, tested, scrapped);
		requests.markItemReportIssued(id, tested, "TC1", TODAY, engineer);
		equipment.decommission(scrapped, "Tube burnt out", TODAY, engineer);
		Map<String, Object> item = ((List<Map<String, Object>>) requests.get(id).get("items")).get(1);
		assertThat(item).containsEntry("itemStatus", "NOT_TESTED")
			.containsEntry("notTestedReason", "Machine decommissioned: Tube burnt out");
		assertThat(requestStatus(id)).isEqualTo("COMPLETED");
		equipment.recommission(scrapped, engineer);
		assertThat(requestStatus(id)).isEqualTo("COMPLETED");
		assertThat(((List<Map<String, Object>>) requests.get(id).get("items")).get(1)).containsEntry("itemStatus", "NOT_TESTED");
	}

	@Test
	void decommissioningTheLastMachineCancelsTheRequest() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long id = request(client, machine);
		equipment.decommission(machine, "Sold to dealer", TODAY, engineer);
		assertThat(requests.get(id)).containsEntry("status", "CANCELLED")
			.containsEntry("cancelReason", "All machines not tested: Machine decommissioned: Sold to dealer");
	}

	/** Decision D3: issued reports stay valid, so the request must be finished instead. */
	@Test
	void requestWithIssuedReportsCannotBeCancelled() {
		long client = client("KG Hospital");
		long first = machine(client, "A1", null);
		long id = request(client, first, machine(client, "A2", null));
		requests.markItemReportIssued(id, first, "TC1", TODAY, engineer);
		ApiException ex = refused(() -> requests.cancel(id, "Client asked to postpone", admin));
		assertThat(ex.status()).isEqualTo(HttpStatus.CONFLICT);
		assertThat(ex).hasMessageContaining("Reports were already issued").hasMessageContaining("Not tested");
		assertThat(requestStatus(id)).isEqualTo("IN_PROGRESS");
	}

	/** Engineers on site record what happened; only the office creates and cancels requests. */
	@Test
	void engineersWorkOnRequestsButDoNotCreateOrCancelThem() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long id = request(client, machine, machine(client, "A2", null));
		assertThat(refused(() -> requests.markNotTested(id, itemId(id, 0), "Room locked", viewer)).status())
			.isEqualTo(HttpStatus.FORBIDDEN);
		assertThat(refused(() -> requests.addNote(id, "Hello", viewer)).status()).isEqualTo(HttpStatus.FORBIDDEN);
		requests.addNote(id, "Gate pass needed", engineer);
		requests.markNotTested(id, itemId(id, 0), "Room locked", engineer);
		assertThat(requests.notes(id)).extracting(row -> row.get("authorName")).containsExactly("engineer");
		assertThat(refused(() -> requests.cancel(id, "Client asked to postpone", engineer)).status())
			.isEqualTo(HttpStatus.FORBIDDEN);
	}

	@Test
	void schedulerMovesAVisitInOneCall() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long id = request(client, machine);
		assertThat(refused(() -> requests.markRescheduled(id, VISIT, "Ravi", admin)).status()).isEqualTo(HttpStatus.CONFLICT);
		requests.markScheduled(id, VISIT, "Ravi", admin);
		requests.markRescheduled(id, VISIT.plusDays(4), "Priya", admin);
		assertThat(requests.get(id)).containsEntry("status", "SCHEDULED")
			.containsEntry("visitDate", "2026-12-07")
			.containsEntry("engineer", "Priya");
		assertThat(requests.activity(id)).filteredOn(row -> "RESCHEDULE".equals(row.get("action")))
			.singleElement()
			.satisfies(row -> assertThat(row).containsEntry("from", "2026-12-03").containsEntry("to", "2026-12-07"));
		requests.markItemReportIssued(id, machine, "TC1", TODAY, engineer);
		assertThat(refused(() -> requests.markRescheduled(id, VISIT, "Ravi", admin)).status()).isEqualTo(HttpStatus.CONFLICT);
	}

	@Test
	void ulrNumberIsUsedOnce() {
		long client = client("KG Hospital");
		long first = machine(client, "A1", null);
		long second = machine(client, "A2", null);
		long one = request(client, first);
		long two = request(client, second);
		requests.markItemReportIssued(one, first, "TC1", TODAY, engineer);
		ApiException ex = refused(() -> requests.markItemReportIssued(two, second, "TC1", TODAY, engineer));
		assertThat(ex.status()).isEqualTo(HttpStatus.CONFLICT);
		assertThat(ex).hasMessage("This ULR number is already used on BRS/26/RN/0001");
		assertThat(refused(() -> requests.markItemReportIssued(one, first, "TC1", TODAY, engineer))).hasMessageContaining("already");
		requests.markItemReportIssued(two, second, "TC2", TODAY, engineer);
	}

	@Test
	void theBoardShowsOpenAndRecentlyCompletedRequests() {
		long client = client("KG Hospital");
		long open = request(client, machine(client, "A1", null));
		long recent = completed(client, "A2");
		long old = completed(client, "A3");
		jdbc.sql("UPDATE service_request SET completed_at = now() - INTERVAL '60 days' WHERE id = :id").param("id", old).update();
		long cancelled = request(client, machine(client, "A4", null));
		requests.cancel(cancelled, "Client asked to postpone", admin);
		assertThat(items(requests.list(null, null, null, null, null, null, true))).extracting(row -> row.get("id"))
			.containsExactlyInAnyOrder(open, recent);
		assertThat(requests.list(null, null, null, null, null, 2, false)).containsEntry("total", 4L).containsEntry("page", 2);
	}

	private long completed(long client, String serial) {
		long machine = machine(client, serial, null);
		long id = request(client, machine);
		requests.markItemReportIssued(id, machine, "TC-" + serial, TODAY, engineer);
		return id;
	}

	@Test
	void inProgressWithNoActivityForTwoWeeksIsStuck() {
		long client = client("KG Hospital");
		long first = machine(client, "A1", null);
		long second = machine(client, "A2", null);
		long fresh = request(client, first);
		long idle = request(client, second);
		requests.markItemInProgress(fresh, first, engineer);
		requests.markItemInProgress(idle, second, engineer);
		jdbc.sql("UPDATE service_request SET updated_at = TIMESTAMPTZ '2026-11-14 10:00+05:30' WHERE id = :id")
			.param("id", idle)
			.update();
		assertThat(requests.get(fresh)).containsEntry("stuck", false);
		assertThat(requests.get(idle)).containsEntry("stuck", true);
	}

	@Test
	void oneCallRecordsTheReportAndMovesTheDueDate() {
		long client = client("KG Hospital");
		long first = machine(client, "A1", "2024-11-22");
		long second = machine(client, "A2", null);
		long one = request(client, first);
		long two = request(client, second);
		qaReports.recordQaReport(one, first, "TC1", TODAY, TODAY.minusDays(2), "PASS", engineer);
		assertThat(equipment.get(first)).containsEntry("lastQaDate", "2026-11-27");
		assertThat(requests.get(one)).containsEntry("status", "COMPLETED");
		assertThat(refused(() -> qaReports.recordQaReport(two, second, "TC1", TODAY, TODAY, "PASS", engineer)).status())
			.isEqualTo(HttpStatus.CONFLICT);
		assertThat(equipment.get(second)).containsEntry("lastQaDate", null);
		assertThat(requests.get(two)).containsEntry("status", "NEW");
	}

	/**
	 * The ULR register: a row per machine. The newest report's recalibration date is the machine's next due date; a
	 * report re-tested since keeps the date it set; a failed QA and a report not yet issued say so.
	 */
	@Test
	void ulrRegisterShowsEachMachineWithItsRecalibrationDate() {
		long client = client("KG Hospital");
		long retested = machine(client, "A1", null);
		long dueSoon = machine(client, "A2", "2024-12-20");
		long failed = machine(client, "A3", null);
		long pending = machine(client, "A4", null);
		long first = request(client, retested);
		qaReports.recordQaReport(first, retested, "ULR-1", TODAY.minusDays(8), LocalDate.of(2026, 11, 20), "PASS", engineer);
		long second = request(client, retested, dueSoon, failed, pending);
		qaReports.recordQaReport(second, retested, "ULR-2", TODAY, LocalDate.of(2026, 11, 28), "PASS", engineer);
		requests.markItemReportIssued(second, dueSoon, "ULR-3", TODAY, engineer);
		qaReports.recordQaReport(second, failed, "ULR-4", TODAY, TODAY, "FAIL", engineer);

		Map<String, Map<String, Object>> rows = new java.util.HashMap<>();
		items(requests.listItems(null, client, null, null, null, null))
			.forEach(r -> rows.put(r.get("ulrNo") == null ? "pending" : (String) r.get("ulrNo"), r));
		assertThat(rows).hasSize(5);
		assertThat(rows.get("ULR-1")).containsEntry("requestId", first).containsEntry("testDate", "2026-11-20")
			.containsEntry("qaResult", "PASS").containsEntry("recalibrationDate", "2028-11-19")
			.containsEntry("reminder", "RETESTED").containsEntry("daysLeft", null);
		assertThat(rows.get("ULR-2")).containsEntry("testDate", "2026-11-28")
			.containsEntry("recalibrationDate", equipment.get(retested).get("nextDueDate"))
			.containsEntry("recalibrationDate", "2028-11-27").containsEntry("reminder", "VALID")
			.containsEntry("daysLeft", (int) java.time.temporal.ChronoUnit.DAYS.between(TODAY, LocalDate.of(2028, 11, 27)))
			.containsEntry("clientState", "Tamil Nadu").containsEntry("serialNo", "A1");
		assertThat(rows.get("ULR-3")).containsEntry("testDate", null).containsEntry("recalibrationDate", "2026-12-19")
			.containsEntry("reminder", "DUE_SOON").containsEntry("daysLeft", 20);
		assertThat(rows.get("ULR-4")).containsEntry("qaResult", "FAIL").containsEntry("reminder", "FAILED")
			.containsEntry("daysLeft", null);
		assertThat(rows.get("pending")).containsEntry("equipmentId", pending).containsEntry("reportDate", null)
			.containsEntry("recalibrationDate", null).containsEntry("reminder", "PENDING");
		assertThat(items(requests.listItems(null, null, null, null, "a3", null))).extracting(r -> r.get("ulrNo"))
			.containsExactly("ULR-4");
	}

	/** The list shows each request's ULR numbers and the soonest next QA of its machines, and finds a request by ULR. */
	@Test
	void listShowsUlrNumbersAndTheNextQa() {
		long client = client("KG Hospital");
		long first = machine(client, "A1", "2024-11-22");
		long second = machine(client, "A2", null);
		long third = machine(client, "A3", null);
		long id = request(client, first, second, third);
		requests.markItemReportIssued(id, third, "TC-0003", TODAY, engineer);
		requests.markItemReportIssued(id, second, "TC-0002", TODAY, engineer);
		long murugan = client("Sri Murugan Scans");
		long other = request(murugan, machine(murugan, "B1", null));
		Map<String, Object> row = items(requests.list(null, null, null, null, null, null, false)).stream()
			.filter(r -> Long.valueOf(id).equals(r.get("id")))
			.findFirst()
			.orElseThrow();
		assertThat(row).containsEntry("ulrNos", "TC-0002, TC-0003")
			.containsEntry("nextDueDate", "2026-11-21")
			.containsEntry("dueStatus", "OVERDUE")
			.containsEntry("daysLeft", -8);
		assertThat(items(requests.list(null, null, null, null, null, null, false))).filteredOn(r -> Long.valueOf(other).equals(r.get("id")))
			.singleElement()
			.satisfies(r -> assertThat(r).containsEntry("ulrNos", null).containsEntry("dueStatus", "NO_QA"));
		assertThat(items(requests.list(null, null, null, null, "tc-0003", null, false))).extracting(r -> r.get("id"))
			.containsExactly(id);
	}

	@Test
	void cancelNeedsAReasonAndIsFinal() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long id = request(client, machine);
		assertThat(refused(() -> requests.cancel(id, "too short", admin)).field()).isEqualTo("reason");
		requests.cancel(id, "Client asked to postpone", admin);
		assertThat(refused(() -> requests.cancel(id, "Client asked to postpone", admin)).status())
			.isEqualTo(HttpStatus.CONFLICT);
		assertThat(refused(() -> requests.markScheduled(id, VISIT, "Ravi", admin)).status()).isEqualTo(HttpStatus.CONFLICT);
		assertThat(refused(() -> requests.markItemInProgress(id, machine, engineer)).status())
			.isEqualTo(HttpStatus.CONFLICT);
	}

	@Test
	void completedCannotBeCancelled() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long id = request(client, machine);
		requests.markItemReportIssued(id, machine, "TC1", TODAY, engineer);
		assertThat(requestStatus(id)).isEqualTo("COMPLETED");
		assertThat(refused(() -> requests.cancel(id, "Client asked to postpone", admin)).status())
			.isEqualTo(HttpStatus.CONFLICT);
	}

	@Test
	void stuckAfterSevenDaysOrAMissedVisit() {
		long client = client("KG Hospital");
		long week = dated(client, "A1", TODAY.minusDays(7));
		long late = dated(client, "A2", TODAY.minusDays(8));
		long missed = dated(client, "A3", TODAY);
		requests.markScheduled(missed, TODAY.minusDays(1), "Ravi", admin);
		assertThat(requests.get(week)).containsEntry("stuck", false).containsEntry("daysOpen", 7);
		assertThat(requests.get(late)).containsEntry("stuck", true);
		assertThat(requests.get(missed)).containsEntry("stuck", true);
		assertThat(lookups.summary()).containsEntry("openRequests", 3L).containsEntry("stuckRequests", 2L)
			.containsEntry("noQa", 3L).containsEntry("activeClients", 1L);
	}

	private long dated(long client, String serial, LocalDate date) {
		return (long) raise(client, date, machine(client, serial, null)).get("id");
	}

	@Test
	void notesAreKeptInOrder() {
		long client = client("KG Hospital");
		long id = request(client, machine(client, "A1", null));
		requests.addNote(id, "Call before the visit", accounts);
		requests.addNote(id, "Gate pass needed", admin);
		assertThat(requests.notes(id)).extracting(row -> row.get("authorName")).containsExactly("accounts", "admin");
	}

	@Test
	void searchFindsClientsMachinesAndRequests() {
		long client = client("KG Hospital");
		request(client, machine(client, "CF-20391", null));
		assertThat((List<?>) lookups.search("kg").get("clients")).hasSize(1);
		assertThat((List<?>) lookups.search("cf 203").get("equipment")).hasSize(1);
		assertThat((List<?>) lookups.search("RN/0001").get("requests")).hasSize(1);
		assertThat((List<?>) lookups.search("%%").get("clients")).isEmpty();
		assertThat((List<?>) lookups.search("k").get("clients")).isEmpty();
	}

	@Test
	void onlyAdminAndAccountsMayEdit() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long id = request(client, machine);
		for (var user : List.of(engineer, viewer)) {
			assertThat(refused(() -> requests.cancel(id, "Client asked to postpone", user)).status())
				.isEqualTo(HttpStatus.FORBIDDEN);
		}
		assertThat(requests.list("NEW", null, null, null, null, null, false)).containsEntry("total", 1L);
	}
}
