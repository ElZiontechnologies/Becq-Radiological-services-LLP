package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.reports.QaReportService;
import com.becq.qamanager.reports.ReportDetails;
import com.becq.qamanager.reports.ReportView;
import com.becq.qamanager.reports.calculation.Modality;
import com.becq.qamanager.reports.calculation.ReportEvaluator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.node.ObjectNode;

/** An authorised QA report is recorded in the ULR register under its ULR and moves the machine's due date. */
class QaReportRegisterTest extends CrmIntegrationTest {

	private static final LocalDate TESTED = LocalDate.of(2026, 11, 27);

	@Autowired
	QaReportService reports;

	@Autowired
	ReportEvaluator evaluator;

	@BeforeEach
	void numbering() {
		// Emptying app_user cascades through report_image to the settings row, so it is put back.
		jdbc.sql("""
				INSERT INTO report_settings (company_name, test_standard, report_notes, ulr_prefix, ulr_next, ulr_digits)
				VALUES ('BECQ', 'AERB', 'Notes', 'TST', 1, 4)
				ON CONFLICT (id) DO UPDATE SET ulr_prefix = 'TST', ulr_next = 1, ulr_digits = 4""").update();
	}

	@Test
	void issuedReportMarksTheMachineOnItsRequestAndMovesTheDueDate() {
		long client = client("KG Hospital");
		long machine = machine(client, "A-1", "2024-11-22");
		long request = request(client, machine);

		ReportView issued = issue(details("A1", requestNo(request), TESTED));

		assertThat(issued.ulr()).isEqualTo("TST0001");
		Map<String, Object> item = items(requests.get(request)).getFirst();
		assertThat(item).containsEntry("itemStatus", "REPORT_ISSUED").containsEntry("ulrNo", "TST0001");
		assertThat(requestStatus(request)).isEqualTo("COMPLETED");
		assertThat(equipment.get(machine)).containsEntry("lastQaDate", "2026-11-27");
		assertThat(link(issued.id())).containsEntry("equipment_id", machine).containsEntry("request_id", request);
	}

	@Test
	void retestWithoutARequestGetsANewUlrAndKeepsTheOldOne() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long first = request(client, machine);
		issue(details("A1", requestNo(first), LocalDate.of(2024, 11, 20)));

		ReportView retest = issue(details("A1", null, TESTED));

		assertThat(retest.ulr()).isEqualTo("TST0002");
		Long made = (Long) link(retest.id()).get("request_id");
		assertThat(made).isNotNull().isNotEqualTo(first);
		assertThat(requestStatus(made)).isEqualTo("COMPLETED");
		Map<String, Map<String, Object>> rows = new java.util.HashMap<>();
		items(requests.listItems(null, client, null, null, null, null)).forEach(r -> rows.put((String) r.get("ulrNo"), r));
		assertThat(rows).hasSize(2);
		assertThat(rows.get("TST0001")).containsEntry("reminder", "RETESTED");
		assertThat(rows.get("TST0002")).containsEntry("reminder", "VALID").containsEntry("testDate", "2026-11-27");
		assertThat(equipment.get(machine)).containsEntry("lastQaDate", "2026-11-27");
	}

	@Test
	void failedTestIsNotIssued() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long request = request(client, machine);
		ObjectNode readings = allNotApplicable();
		readings.putObject("lowc").put("kvp", "70").put("val", "5");

		ReportView draft = reports.create(engineer, Modality.CARM, (Long) null);
		ReportView saved = reports.save(admin, draft.id(), draft.rowVersion(), details("A1", requestNo(request), TESTED), readings);
		reports.submit(admin, saved.id());

		assertThatThrownBy(() -> reports.authorise(admin, saved.id())).hasMessageContaining("passed");
		assertThat(reports.get(admin, saved.id()).ulr()).isNull();
		assertThat(items(requests.get(request)).getFirst()).containsEntry("itemStatus", "PENDING");
	}

	@Test
	void amendmentKeepsTheUlrAndUpdatesTheRegisterRow() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long request = request(client, machine);
		ReportView first = issue(details("A1", requestNo(request), TESTED.minusDays(5)));

		ReportView amendment = reports.amend(admin, first.id(), "Test date typed wrong");
		ReportView amended = submitAndAuthorise(amendment, details("A1", requestNo(request), TESTED));

		assertThat(amended.ulr()).isEqualTo("TST0001");
		assertThat(amended.version()).isEqualTo(2);
		Map<String, Object> row = items(requests.listItems(null, client, null, null, null, null)).getFirst();
		assertThat(row).containsEntry("ulrNo", "TST0001").containsEntry("testDate", "2026-11-27");
		assertThat(equipment.get(machine)).containsEntry("lastQaDate", "2026-11-27");
	}

	@Test
	void ulrAlreadyInTheRegisterStopsTheIssue() {
		long client = client("KG Hospital");
		long imported = machine(client, "B1", null);
		requests.markItemReportIssued(request(client, imported), imported, "TST0001", TODAY, admin);
		long machine = machine(client, "A1", null);
		long request = request(client, machine);

		ReportView report = reports.create(engineer, Modality.CARM, (Long) null);
		ReportView saved = reports.save(engineer, report.id(), report.rowVersion(), details("A1", requestNo(request), TESTED),
				allNotApplicable());
		reports.submit(engineer, saved.id());

		assertThatThrownBy(() -> reports.authorise(admin, saved.id())).hasMessageContaining("already used");
		assertThat(reports.get(admin, saved.id()).ulr()).isNull();
		assertThat(jdbc.sql("SELECT ulr_next FROM report_settings").query(Long.class).single()).isEqualTo(1L);
		assertThat(items(requests.get(request)).getFirst()).containsEntry("itemStatus", "PENDING");
		assertThat(equipment.get(machine)).containsEntry("lastQaDate", null);
	}

	@Test
	void amendmentToAnEarlierTestDateMovesTheDueDateBack() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long request = request(client, machine);
		ReportView first = issue(details("A1", requestNo(request), TESTED));

		ReportView amendment = reports.amend(admin, first.id(), "Date typed wrong");
		submitAndAuthorise(amendment, details("A1", requestNo(request), LocalDate.of(2026, 11, 20)));

		assertThat(equipment.get(machine)).containsEntry("lastQaDate", "2026-11-20")
			.containsEntry("nextDueDate", "2028-11-19");
		Map<String, Object> row = items(requests.listItems(null, client, null, null, null, null)).getFirst();
		assertThat(row).containsEntry("testDate", "2026-11-20").containsEntry("recalibrationDate", "2028-11-19");
	}

	@Test
	void amendingAnOlderReportLeavesANewerTestsDueDate() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		ReportView old = issue(details("A1", requestNo(request(client, machine)), LocalDate.of(2024, 11, 20)));
		issue(details("A1", null, TESTED));

		submitAndAuthorise(reports.amend(admin, old.id(), "Date typed wrong"), details("A1", null, LocalDate.of(2024, 11, 18)));

		assertThat(equipment.get(machine)).containsEntry("lastQaDate", "2026-11-27");
	}

	@Test
	void reportForAMachineNotInTheRegisterIsNotSubmitted() {
		client("KG Hospital");
		ReportView draft = reports.create(engineer, Modality.CARM, (Long) null);
		ReportView saved = reports.save(engineer, draft.id(), draft.rowVersion(), details("ZZ9", null, TESTED),
				allNotApplicable());

		assertThatThrownBy(() -> reports.submit(engineer, saved.id())).isInstanceOfSatisfying(RuntimeException.class,
				ex -> assertThat(ex.getClass().getSimpleName()).isEqualTo("NotReady"));
		assertThat(reports.get(engineer, saved.id()).status().name()).isEqualTo("DRAFT");
	}

	@Test
	void reportStartedFromTheMachineIsRecordedOnIt() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long request = request(client, machine);

		ReportView draft = reports.create(engineer, null, machine);
		ReportView issued = submitAndAuthorise(draft, details("A1", null, TESTED));

		assertThat(items(requests.get(request)).getFirst()).containsEntry("ulrNo", issued.ulr());
		assertThat(link(issued.id())).containsEntry("equipment_id", machine).containsEntry("request_id", request);
	}

	/* ---------- Helpers ---------- */

	private ReportView issue(ReportDetails details) {
		return submitAndAuthorise(reports.create(engineer, Modality.CARM, (Long) null), details);
	}

	private ReportView submitAndAuthorise(ReportView draft, ReportDetails details) {
		ReportView saved = reports.save(admin, draft.id(), draft.rowVersion(), details, allNotApplicable());
		reports.submit(admin, saved.id());
		return reports.authorise(admin, saved.id());
	}

	/** Every C-Arm test marked not feasible, which makes a complete report that passes. */
	private ObjectNode allNotApplicable() {
		ObjectNode readings = (ObjectNode) evaluator.defaults(Modality.CARM).deepCopy();
		List.copyOf(readings.propertyNames()).forEach(key -> readings.putObject(key).put("na", "Not feasible"));
		return readings;
	}

	private static ReportDetails details(String serial, String requestNo, LocalDate tested) {
		return new ReportDetails(requestNo, null, "KG Hospital", null, null, null, null, null, null, "Siemens", "Cios",
				null, serial, null, null, tested, "engineer", null, null, null, null, "Good", null,
				List.of(new ReportDetails.Instrument("Dosimeter", "D1", null, null, LocalDate.of(2027, 6, 30))));
	}

	private String requestNo(long id) {
		return (String) requests.get(id).get("requestNo");
	}

	private Map<String, Object> link(long reportId) {
		return jdbc.sql("SELECT equipment_id, request_id FROM qa_report WHERE id = :id")
			.param("id", reportId)
			.query()
			.singleRow();
	}
}
