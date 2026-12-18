package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.reports.QaReportService;
import com.becq.qamanager.reports.ReportDetails;
import com.becq.qamanager.reports.ReportSettings;
import com.becq.qamanager.reports.ReportSettingsController;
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

	@Autowired
	ReportSettingsController settingsController;

	private long dosimeter;

	@BeforeEach
	void numbering() {
		// Emptying app_user cascades through report_image to the settings row, so it is put back.
		jdbc.sql("""
				INSERT INTO report_settings (company_name, test_standard, report_notes, ulr_prefix, ulr_next, ulr_digits)
				VALUES ('BECQ', 'AERB', 'Notes', 'TST', 1, 4)
				ON CONFLICT (id) DO UPDATE SET ulr_prefix = 'TST', ulr_next = 1, ulr_digits = 4""").update();
		// Emptying app_user also empties the instrument register.
		dosimeter = jdbc.sql("""
				INSERT INTO instrument (name, instrument_type, make, serial_no, valid_until)
				VALUES ('Dosimeter', 'Dosimeter', 'RTI', 'D1', DATE '2027-06-30') RETURNING id""").query(Long.class).single();
	}

	@Test
	void issuedReportMarksTheMachineOnItsRequestAndMovesTheDueDate() {
		long client = client("KG Hospital");
		long machine = machine(client, "A-1", "2024-11-22");
		long request = request(client, machine);

		ReportView issued = issue(machine, details(TESTED));

		assertThat(issued.ulr()).isEqualTo("TST0001");
		Map<String, Object> item = items(requests.get(request)).getFirst();
		assertThat(item).containsEntry("itemStatus", "REPORT_ISSUED").containsEntry("ulrNo", "TST0001");
		assertThat(requestStatus(request)).isEqualTo("COMPLETED");
		assertThat(equipment.get(machine)).containsEntry("lastQaDate", "2026-11-27");
		assertThat(link(issued.id())).containsEntry("equipment_id", machine).containsEntry("request_id", request);
	}

	@Test
	void retestOnANewRequestGetsANewUlrAndKeepsTheOldOne() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long first = request(client, machine);
		issue(machine, details(LocalDate.of(2024, 11, 20)));

		request(client, machine);
		ReportView retest = issue(machine, details(TESTED));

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
	void startingATestTwiceOpensTheSameReport() {
		long client = client("Twice Hospital");
		long machine = machine(client, "T1", "2024-11-22");
		request(client, machine);

		ReportView first = start(machine);
		assertThat(reports.create(engineer, null, machine).id()).isEqualTo(first.id());
		assertThat(reports.create(admin, null, machine).qaNo()).isEqualTo(first.qaNo());
	}

	/** A FAIL is issued with a ULR and recorded in the register; the machine's due date stays. */
	@Test
	void failedTestIsIssuedWithAUlr() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", "2024-11-22");
		long request = request(client, machine);
		ObjectNode readings = allNotApplicable();
		readings.putObject("lowc").put("kvp", "70").put("val", "5");

		ReportView draft = start(machine);
		ReportView saved = reports.save(engineer, draft.id(), draft.rowVersion(), details(TESTED), readings);
		reports.submit(engineer, saved.id());
		reports.pass(admin, saved.id());
		ReportView issued = reports.authorise(admin, saved.id());

		assertThat(issued.ulr()).isEqualTo("TST0001");
		assertThat(issued.evaluation().overall().name()).isEqualTo("FAIL");
		assertThat(items(requests.get(request)).getFirst()).containsEntry("itemStatus", "REPORT_ISSUED")
			.containsEntry("ulrNo", "TST0001");
		assertThat(equipment.get(machine)).containsEntry("lastQaDate", "2024-11-22");
		assertThat(issued.nextDueDate()).isNull();

		// The machine is failed, neither valid nor without QA.
		assertThat(equipment.get(machine)).containsEntry("dueStatus", "FAILED");
		assertThat(items(equipment.due("FAILED", null, null, null, null))).hasSize(1);
		assertThat(items(equipment.due("OVERDUE", null, null, null, null))).isEmpty();
		assertThat(equipment.dueMonths(null)).containsEntry("failed", 1L).containsEntry("overdue", 0L).containsEntry("noQa", 0L);

		// The retest, on a new request, names the report that failed.
		request(client, machine);
		ReportView retest = start(machine);
		assertThat(retest.retestOf()).isEqualTo(issued.id());
		assertThat(retest.retestOfUlr()).isEqualTo("TST0001");
	}

	/** The next ULR cannot be set back onto numbers already used, on reports or imported into the register. */
	@Test
	void nextUlrIsNotSetBackOntoUsedNumbers() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		request(client, machine);
		issue(machine, details(TESTED));
		long imported = machine(client, "B1", null);
		requests.markItemReportIssued(request(client, imported), imported, "TST0005", TODAY, admin);
		ReportSettings current = settingsController.get();

		assertThatThrownBy(() -> settingsController.update(admin, withNextUlr(current, 1)))
			.hasMessageContaining("TST0005 is already used").hasMessageContaining("6 or higher");
		assertThatThrownBy(() -> settingsController.update(admin, withNextUlr(current, 3))).hasMessageContaining("TST0005");
		assertThat(jdbc.sql("SELECT ulr_next FROM report_settings").query(Long.class).single()).isEqualTo(2L);

		assertThat(settingsController.update(admin, withNextUlr(current, 6)).ulrNext()).isEqualTo(6L);
		assertThat(settingsController.update(admin, withNextUlr(current, 40)).ulrNext()).isEqualTo(40L);
		// Set too high by mistake, it may come down again while those numbers are unused.
		assertThat(settingsController.update(admin, withNextUlr(current, 6)).ulrNext()).isEqualTo(6L);
	}

	@Test
	void nextUlrWithMoreDigitsThanSetIsRefused() {
		ReportSettings current = settingsController.get();
		assertThatThrownBy(() -> settingsController.update(admin, withNextUlr(current, 10005)))
			.hasMessageContaining("more digits");
		assertThat(settingsController.update(admin, withNextUlr(current, 9999)).ulrNext()).isEqualTo(9999L);
	}

	/** A counter past its digits (set before this was checked) stops the issue instead of cutting the number. */
	@Test
	void ulrPastItsDigitsIsNotIssuedCut() {
		jdbc.sql("UPDATE report_settings SET ulr_next = 10005").update();
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		request(client, machine);
		ReportView draft = start(machine);
		ReportView saved = reports.save(engineer, draft.id(), draft.rowVersion(), details(TESTED), measured());
		reports.submit(engineer, saved.id());

		reports.pass(admin, saved.id());
		assertThatThrownBy(() -> reports.authorise(admin, saved.id())).extracting("problems").asString()
			.contains("more than 4 digits");
		assertThat(reports.get(admin, saved.id()).ulr()).isNull();
	}

	/**
	 * Submitted before submitters were recorded: no one may authorise it, since who tested it is not known. Returned and
	 * submitted again, it is authorised by another reviewer.
	 */
	@Test
	void reportWithNoRecordedSubmitterIsSubmittedAgainBeforeTheIssue() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		request(client, machine);
		ReportView first = issue(machine, details(TESTED.minusDays(5)));
		ReportView amendment = reports.amend(admin, first.id(), "Test date typed wrong");
		ReportView saved = reports.save(admin, amendment.id(), amendment.rowVersion(), details(TESTED), measured());
		SessionUser manager = manager();
		reports.submit(manager, saved.id());
		jdbc.sql("UPDATE qa_report SET submitted_by = NULL WHERE id = :id").param("id", saved.id()).update();

		assertThat(reports.get(manager, saved.id()).actions().authorise()).isFalse();
		assertThat(reports.get(manager, saved.id()).actions().review()).isTrue();
		assertThatThrownBy(() -> reports.authorise(manager, saved.id())).hasMessageContaining("submitted again");
		assertThatThrownBy(() -> reports.authorise(admin, saved.id())).hasMessageContaining("submitted again");

		reports.returnToEngineer(admin, saved.id(), "Submit again");
		reports.submit(manager, saved.id());
		assertThatThrownBy(() -> reports.authorise(manager, saved.id())).hasMessageContaining("You tested");
		reports.pass(admin, saved.id());
		assertThat(reports.authorise(admin, saved.id()).ulr()).isEqualTo("TST0001");
	}

	private static ReportSettings withNextUlr(ReportSettings s, long next) {
		return new ReportSettings(s.companyName(), s.companyTagline(), s.companyAddress(), s.companyPhone(),
				s.companyEmail(), s.companyWebsite(), s.ulrPrefix(), next, s.ulrDigits(), s.qaPrefix(),
				s.qaFrequencyMonths(), s.testStandard(), s.reportNotes(), s.signatoryName(), s.signatoryTitle(),
				s.signatoryDesignation(), s.qrImageId(), s.signatureImageId(), s.sealImageId(), s.nablImageId(),
				s.companyGstin(), s.nablCertificate());
	}

	@Test
	void amendmentKeepsTheUlrAndUpdatesTheRegisterRow() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		request(client, machine);
		ReportView first = issue(machine, details(TESTED.minusDays(5)));

		ReportView amendment = reports.amend(admin, first.id(), "Test date typed wrong");
		ReportView amended = submitAndAuthorise(admin, amendment, details(TESTED));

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

		ReportView report = start(machine);
		ReportView saved = reports.save(engineer, report.id(), report.rowVersion(), details(TESTED), measured());
		reports.submit(engineer, saved.id());

		reports.pass(admin, saved.id());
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
		request(client, machine);
		ReportView first = issue(machine, details(TESTED));

		ReportView amendment = reports.amend(admin, first.id(), "Date typed wrong");
		submitAndAuthorise(admin, amendment, details(LocalDate.of(2026, 11, 20)));

		assertThat(equipment.get(machine)).containsEntry("lastQaDate", "2026-11-20")
			.containsEntry("nextDueDate", "2028-11-19");
		Map<String, Object> row = items(requests.listItems(null, client, null, null, null, null)).getFirst();
		assertThat(row).containsEntry("testDate", "2026-11-20").containsEntry("recalibrationDate", "2028-11-19");
	}

	@Test
	void amendingAnOlderReportLeavesANewerTestsDueDate() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		request(client, machine);
		ReportView old = issue(machine, details(LocalDate.of(2024, 11, 20)));
		request(client, machine);
		issue(machine, details(TESTED));

		submitAndAuthorise(admin, reports.amend(admin, old.id(), "Date typed wrong"), details(LocalDate.of(2024, 11, 18)));

		assertThat(equipment.get(machine)).containsEntry("lastQaDate", "2026-11-27");
	}

	@Test
	void reportWithEveryTestNotFeasibleIsNotSubmittedOrIssued() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		request(client, machine);
		ReportView draft = start(machine);
		ReportView saved = reports.save(engineer, draft.id(), draft.rowVersion(), details(TESTED), allNotApplicable());

		assertThat(saved.evaluation().overall().name()).isEqualTo("INCOMPLETE");
		assertThatThrownBy(() -> reports.submit(engineer, saved.id())).isInstanceOfSatisfying(RuntimeException.class,
				ex -> assertThat(ex.getClass().getSimpleName()).isEqualTo("NotReady"))
			.extracting("problems").asString().contains("No test was measured");
		assertThat(reports.get(engineer, saved.id()).status().name()).isEqualTo("DRAFT");
	}

	@Test
	void testDateInTheFutureIsNotSubmitted() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		request(client, machine);
		ReportView draft = start(machine);
		LocalDate tomorrow = LocalDate.now(java.time.ZoneId.of("Asia/Kolkata")).plusDays(1);
		ReportView saved = reports.save(engineer, draft.id(), draft.rowVersion(), details(tomorrow), measured());

		assertThatThrownBy(() -> reports.submit(engineer, saved.id())).extracting("problems").asString().contains("future");
	}

	@Test
	void instrumentsAreTheRegistersAndATypedOneIsNotSubmitted() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		request(client, machine);
		ReportView draft = start(machine);
		ReportDetails typed = withInstruments(details(TESTED),
				new ReportDetails.Instrument("Dosimeter", "FAKE", "Acme", null, LocalDate.of(2099, 1, 1), dosimeter),
				new ReportDetails.Instrument("Home-made meter", "X1", "Acme", null, LocalDate.of(2099, 1, 1), null));

		ReportView saved = reports.save(engineer, draft.id(), draft.rowVersion(), typed, measured());

		assertThat(saved.details().instruments().getFirst())
			.isEqualTo(new ReportDetails.Instrument("Dosimeter", "D1", "RTI", null, LocalDate.of(2027, 6, 30), dosimeter));
		assertThat(saved.details().instruments().get(1).serialNo()).isNull();
		assertThatThrownBy(() -> reports.submit(engineer, saved.id())).extracting("problems").asString().contains("not in the instrument register");
	}

	@Test
	void reportIsIssuedWithTheInstrumentsAsTheRegisterHasThemAtTheIssue() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		request(client, machine);
		ReportView draft = start(machine);
		ReportView saved = reports.save(engineer, draft.id(), draft.rowVersion(), details(TESTED), measured());
		reports.submit(engineer, saved.id());
		jdbc.sql("UPDATE instrument SET serial_no = 'D2', make = 'Fluke', valid_until = DATE '2028-01-31' WHERE id = :id")
			.param("id", dosimeter).update();

		reports.pass(admin, saved.id());
		ReportView issued = reports.authorise(admin, saved.id());

		assertThat(issued.details().instruments().getFirst())
			.isEqualTo(new ReportDetails.Instrument("Dosimeter", "D2", "Fluke", null, LocalDate.of(2028, 1, 31), dosimeter));
	}

	@Test
	void reportStartedFromTheMachineIsRecordedOnItsVisitsRequest() {
		long client = client("KG Hospital");
		long machine = machine(client, "A1", null);
		long request = request(client, machine);

		ReportView draft = start(machine);
		assertThat(draft.details().requestNo()).isEqualTo(requestNo(request));
		ReportView issued = submitAndAuthorise(engineer, draft, details(TESTED));

		assertThat(items(requests.get(request)).getFirst()).containsEntry("ulrNo", issued.ulr());
		assertThat(link(issued.id())).containsEntry("equipment_id", machine).containsEntry("request_id", request);
	}

	/* ---------- Helpers ---------- */

	/** Tests the machine on the visit booked for its open request, as the engineer the visit is assigned to. */
	private ReportView start(long machine) {
		long request = jdbc.sql("""
				SELECT r.id FROM service_request_item i JOIN service_request r ON r.id = i.request_id
				WHERE i.equipment_id = :machine AND i.item_status IN ('PENDING', 'IN_PROGRESS')
				  AND r.status IN ('NEW', 'SCHEDULED', 'IN_PROGRESS')
				ORDER BY r.request_date, r.id LIMIT 1""").param("machine", machine).query(Long.class).single();
		jdbc.sql("""
				INSERT INTO visit (request_id, visit_date, engineer_id)
				SELECT :request, :date, :engineer WHERE NOT EXISTS
				  (SELECT 1 FROM visit WHERE request_id = :request AND cancelled_at IS NULL)""")
			.param("request", request).param("date", TODAY).param("engineer", engineer.id()).update();
		// The visit covers every machine of the request, as the Scheduler books it when none are picked.
		jdbc.sql("""
				INSERT INTO visit_machine (visit_id, request_item_id)
				SELECT v.id, i.id FROM visit v JOIN service_request_item i ON i.request_id = v.request_id
				WHERE v.request_id = :request AND v.cancelled_at IS NULL
				ON CONFLICT DO NOTHING""")
			.param("request", request).update();
		return reports.create(engineer, null, machine);
	}

	private ReportView issue(long machine, ReportDetails details) {
		return submitAndAuthorise(engineer, start(machine), details);
	}

	/** Authorised by a reviewer who did not submit it. */
	private ReportView submitAndAuthorise(SessionUser tester, ReportView draft, ReportDetails details) {
		ReportView saved = reports.save(tester, draft.id(), draft.rowVersion(), details, measured());
		reports.submit(tester, saved.id());
		SessionUser reviewer = tester.id() == admin.id() ? manager() : admin;
		reports.pass(reviewer, saved.id());
		return reports.authorise(reviewer, saved.id());
	}

	private SessionUser manager() {
		long id = jdbc.sql("""
				INSERT INTO app_user (username, full_name, role, password_hash)
				VALUES ('manager', 'manager', 'TECHNICAL_MANAGER', 'x')
				ON CONFLICT (username) DO UPDATE SET role = EXCLUDED.role RETURNING id""").query(Long.class).single();
		return new SessionUser(id, "manager", "manager", "TECHNICAL_MANAGER");
	}

	/** Every C-Arm test marked not feasible: nothing was measured. */
	private ObjectNode allNotApplicable() {
		ObjectNode readings = (ObjectNode) evaluator.defaults(Modality.CARM).deepCopy();
		List.copyOf(readings.propertyNames()).forEach(key -> readings.putObject(key).put("na", "Not feasible"));
		return readings;
	}

	/** One C-Arm test measured and passed, the rest not feasible: a complete report that passes. */
	private ObjectNode measured() {
		ObjectNode readings = allNotApplicable();
		readings.putObject("lowc").put("kvp", "70").put("val", "2");
		return readings;
	}

	private ReportDetails details(LocalDate tested) {
		return withInstruments(new ReportDetails(null, null, "KG Hospital", null, null, null, null, null, null, "Siemens",
				"Cios", null, "A1", null, null, tested, "engineer", null, null, null, null, "Good", null, List.of()),
				new ReportDetails.Instrument(null, null, null, null, null, dosimeter));
	}

	private static ReportDetails withInstruments(ReportDetails d, ReportDetails.Instrument... instruments) {
		return new ReportDetails(d.requestNo(), d.requestDate(), d.customerName(), d.customerAddress(), d.customerGstin(),
				d.contactName(), d.contactPhone(), d.contactDesignation(), d.contactEmail(), d.make(), d.model(),
				d.equipmentId(), d.serialNo(), d.maxKvp(), d.maxMas(), d.testDate(), d.engineerName(),
				d.engineerDesignation(), d.temperature(), d.humidity(), d.placeOfSupply(), d.workingCondition(), d.remarks(),
				List.of(instruments));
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
