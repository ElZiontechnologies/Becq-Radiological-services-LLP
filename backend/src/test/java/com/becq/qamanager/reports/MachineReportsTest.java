package com.becq.qamanager.reports;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.reports.calculation.Modality;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * A QA report started from a machine stays that machine's: its type and front page come from the register, its
 * client and serial no. cannot be changed, an amendment keeps the link, and the machine's QR code shows only its own
 * current issued reports, latest test first, two at most.
 */
@SpringBootTest
@ActiveProfiles("test")
@Transactional
class MachineReportsTest {

	@Autowired
	QaReportService service;

	@Autowired
	JdbcClient jdbc;

	@Autowired
	JsonMapper mapper;

	private SessionUser admin;
	private SessionUser viewer;
	private String tag;
	private SessionUser engineer;
	private long carm;
	private long otherCarm;
	private long hospital;
	private long visit;

	@BeforeEach
	void data() {
		tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
		// Another test class empties users with TRUNCATE … CASCADE, which also takes the single settings row; put it
		// back for this test (rolled back with it).
		jdbc.sql("""
				INSERT INTO report_settings (company_name, test_standard, report_notes)
				VALUES ('BECQ Radiological Service Provider LLP', 'AERB/RF-MED/SC-3', 'Test notes')
				ON CONFLICT (id) DO NOTHING""").update();
		admin = user("ADMIN");
		viewer = user("VIEWER");
		engineer = user("ENGINEER");
		hospital = jdbc.sql("""
				INSERT INTO client (client_code, name, name_norm, type, address, city, state, state_code, pin, gstin)
				VALUES (:code, :name, :norm, 'HOSPITAL', '1 Main Road', 'Chennai', 'Tamil Nadu', '33', '600001', NULL)
				RETURNING id""")
			.param("code", "MR-" + tag).param("name", "Report Hospital " + tag).param("norm", "report hospital " + tag.toLowerCase())
			.query(Long.class).single();
		carm = machine(hospital, "C_ARM", "1", "IN_SERVICE");
		otherCarm = machine(hospital, "C_ARM", "2", "IN_SERVICE");
		visit = visit(admin, carm, otherCarm);
	}

	/** A request for the machines' QA tests with a visit booked on it for the engineer. */
	private long visit(SessionUser assigned, long... machines) {
		long request = jdbc.sql("""
				INSERT INTO service_request (request_no, request_date, client_id, status, visit_date)
				VALUES (:no, CURRENT_DATE, :client, 'SCHEDULED', CURRENT_DATE) RETURNING id""")
			.param("no", "SRF-" + tag).param("client", hospital).query(Long.class).single();
		for (long machine : machines) {
			jdbc.sql("""
					INSERT INTO service_request_item (request_id, equipment_id, service_type)
					VALUES (:request, :machine, 'QA_TEST')""").param("request", request).param("machine", machine).update();
		}
		long id = jdbc.sql("""
				INSERT INTO visit (request_id, visit_date, engineer_id) VALUES (:request, CURRENT_DATE, :engineer)
				RETURNING id""").param("request", request).param("engineer", assigned.id()).query(Long.class).single();
		// The visit covers every machine of the request, as the Scheduler books it when none are picked.
		jdbc.sql("""
				INSERT INTO visit_machine (visit_id, request_item_id)
				SELECT :visit, i.id FROM service_request_item i WHERE i.request_id = :request""")
			.param("visit", id).param("request", request).update();
		return id;
	}

	private int others;

	/** Another user of the role, besides the ones every test has. */
	private SessionUser another(String role) {
		return user(role, "mr-" + role.toLowerCase() + "-" + (++others) + "-" + tag.toLowerCase());
	}

	private SessionUser user(String role) {
		return user(role, "mr-" + role.toLowerCase() + "-" + tag.toLowerCase());
	}

	private SessionUser user(String role, String name) {
		long id = jdbc.sql("""
				INSERT INTO app_user (username, full_name, role, password_hash)
				VALUES (:name, :name, :role, 'x') RETURNING id""").param("name", name).param("role", role)
			.query(Long.class).single();
		return new SessionUser(id, name, name, role);
	}

	private long machine(long client, String modality, String suffix, String status) {
		return jdbc.sql("""
				INSERT INTO equipment (client_id, modality, make, model, serial_no, serial_norm, max_kvp, status)
				VALUES (:client, :modality, 'Siemens', 'Arcadis', :serial, :serial, 110.00, :status) RETURNING id""")
			.param("client", client).param("modality", modality).param("serial", "SN" + tag + suffix).param("status", status)
			.query(Long.class).single();
	}

	/** Marks a report issued as authorising would, with its own results and the settings in force. */
	private void issue(long id, String ulr, String testDate, String status) {
		ReportView v = service.get(admin, id);
		jdbc.sql("""
				UPDATE qa_report SET status = :status, ulr = :ulr, version = 1, issued_on = CAST(:date AS date),
				    details = jsonb_set(details, '{testDate}', to_jsonb(CAST(:date AS text))),
				    evaluation = CAST(:evaluation AS jsonb), issued_settings = CAST(:settings AS jsonb),
				    authorised_by_name = 'Reviewer'
				WHERE id = :id""")
			.param("status", status).param("ulr", ulr).param("date", testDate)
			.param("evaluation", mapper.writeValueAsString(v.evaluation()))
			.param("settings", mapper.writeValueAsString(v.settings()))
			.param("id", id).update();
	}

	@Test
	void aTestStartedFromAMachineTakesItsTypeAndFrontPage() {
		ReportView r = service.create(admin, null, carm);
		assertThat(r.modality()).isEqualTo(Modality.CARM);
		assertThat(r.equipmentId()).isEqualTo(carm);
		assertThat(r.details().customerName()).isEqualTo("Report Hospital " + tag);
		assertThat(r.details().serialNo()).isEqualTo("SN" + tag + "1");
		assertThat(r.details().make()).isEqualTo("Siemens");
		assertThat(r.details().maxKvp()).isEqualTo("110");
		assertThat(r.details().customerAddress()).isEqualTo("1 Main Road, Chennai, Tamil Nadu - 600001");
	}

	@Test
	void aWrongTypeOrARetiredMachineIsRefused() {
		assertThatThrownBy(() -> service.create(admin, Modality.MAMMO, carm)).isInstanceOf(ReportExceptions.BadRequest.class);
		long retired = jdbc.sql("SELECT client_id FROM equipment WHERE id = :id").param("id", carm).query(Long.class).single();
		long old = machine(retired, "C_ARM", "9", "IN_SERVICE");
		jdbc.sql("""
				UPDATE equipment SET status = 'DECOMMISSIONED', decommissioned_on = CURRENT_DATE,
				    decommission_reason = 'Replaced by a new unit' WHERE id = :id""").param("id", old).update();
		assertThatThrownBy(() -> service.create(admin, null, old)).isInstanceOf(ReportExceptions.BadRequest.class);
		assertThatThrownBy(() -> service.create(admin, null, 999_999_999L)).isInstanceOf(ReportExceptions.BadRequest.class);
		assertThatThrownBy(() -> service.create(admin, null, null)).isInstanceOf(ReportExceptions.BadRequest.class);
	}

	@Test
	void theClientAndSerialOfAMachineReportCannotBeChanged() {
		ReportView r = service.create(admin, null, carm);
		ReportDetails d = r.details();
		ReportDetails changed = new ReportDetails(d.requestNo(), d.requestDate(), "Another Hospital", d.customerAddress(),
				d.customerGstin(), d.contactName(), d.contactPhone(), d.contactDesignation(), d.contactEmail(), "GE",
				d.model(), d.equipmentId(), "SN-OTHER", d.maxKvp(), d.maxMas(), LocalDate.of(2026, 3, 1), "Ravi",
				d.engineerDesignation(), d.temperature(), d.humidity(), d.placeOfSupply(), d.workingCondition(),
				d.remarks(), d.instruments());
		ReportView saved = service.save(admin, r.id(), r.rowVersion(), changed, r.readings());
		assertThat(saved.details().customerName()).isEqualTo("Report Hospital " + tag);
		assertThat(saved.details().serialNo()).isEqualTo("SN" + tag + "1");
		assertThat(saved.details().make()).isEqualTo("GE");
		// The engineer and the request are the visit's.
		assertThat(saved.details().engineerName()).isEqualTo("mr-admin-" + tag.toLowerCase());
		assertThat(saved.details().requestNo()).isEqualTo("SRF-" + tag);
		assertThat(saved.visitId()).isEqualTo(visit);
	}

	@Test
	void aTestIsNotStartedWithoutAMachineOrAVisit() {
		assertThatThrownBy(() -> service.create(admin, Modality.CARM, null)).isInstanceOf(ReportExceptions.BadRequest.class);
		long unbooked = machine(hospital, "C_ARM", "7", "IN_SERVICE");
		assertThatThrownBy(() -> service.create(admin, null, unbooked)).isInstanceOf(ReportExceptions.BadRequest.class)
			.hasMessageContaining("No visit");
		jdbc.sql("UPDATE visit SET cancelled_at = now(), cancel_reason = 'Hospital closed' WHERE id = :id")
			.param("id", visit).update();
		assertThatThrownBy(() -> service.create(admin, null, carm)).isInstanceOf(ReportExceptions.BadRequest.class);
	}

	/** PRD section 9: the queue is shared, so anyone who may test works on a report without being assigned. */
	@Test
	void anyTesterStartsAndSubmitsWithoutBeingAssigned() {
		assertThat(service.assignedVisits(engineer, Modality.CARM)).extracting(VisitLink.Assigned::equipmentId)
			.contains(carm, otherCarm);

		ReportView r = ready(engineer, service.create(engineer, null, carm));
		assertThat(service.get(engineer, r.id()).actions().submit()).isTrue();
		assertThatThrownBy(() -> service.create(viewer, null, otherCarm)).isInstanceOf(ReportExceptions.Forbidden.class);
		service.submit(engineer, r.id());
	}

	/** PRD: office staff prepare a field engineer's report without being assigned; tester and entry user are kept apart. */
	@Test
	void officeStaffPrepareTheReportOfAnEngineersVisit() {
		jdbc.sql("UPDATE visit SET engineer_id = :e WHERE id = :id").param("e", engineer.id()).param("id", visit).update();
		SessionUser office = user("REPORT_STAFF");
		assertThat(service.assignedVisits(office, Modality.CARM)).filteredOn(v -> List.of(carm, otherCarm).contains(v.equipmentId()))
			.extracting(VisitLink.Assigned::equipmentId)
			.containsExactlyInAnyOrder(carm, otherCarm);

		ReportView r = ready(office, service.create(office, null, carm));
		assertThat(r.details().engineerName()).isEqualTo(engineer.name());
		assertThat(r.createdByName()).isEqualTo(office.name());
		assertThat(service.assignedVisits(office, Modality.CARM)).filteredOn(v -> v.equipmentId() == carm)
			.extracting(VisitLink.Assigned::reportId).containsExactly(r.id());
		assertThat(jdbc.sql("SELECT engineer_id FROM visit WHERE id = :id").param("id", visit).query(Long.class).single())
			.isEqualTo(engineer.id());
		// The queue is shared: an engineer who is not on the visit reads it too.
		assertThat(service.get(engineer, r.id()).id()).isEqualTo(r.id());
		assertThat(service.get(another("ENGINEER"), r.id()).id()).isEqualTo(r.id());

		service.submit(office, r.id());
		assertThat(service.get(office, r.id()).actions().pass()).isFalse();
		assertThatThrownBy(() -> service.pass(office, r.id())).isInstanceOf(ReportExceptions.Forbidden.class);
		assertThatThrownBy(() -> service.create(viewer, null, otherCarm)).isInstanceOf(ReportExceptions.Forbidden.class);
	}

	@Test
	void aMachineHasOneOpenReportOnAVisit() {
		ReportView r = service.create(admin, null, carm);
		assertThat(service.create(engineer, null, carm).id()).isEqualTo(r.id());
		assertThatThrownBy(() -> jdbc.sql("""
				INSERT INTO qa_report (qa_no, modality, details, readings, overall, equipment_id, visit_id, created_by_name)
				SELECT 'DUP-' || :tag, modality, details, readings, overall, equipment_id, visit_id, created_by_name
				FROM qa_report WHERE id = :id""").param("tag", tag).param("id", r.id()).update())
			.isInstanceOf(org.springframework.dao.DuplicateKeyException.class);
	}

	@Test
	void aWithdrawnReportMakesRoomForAnother() {
		ReportView r = service.create(admin, null, carm);
		service.withdraw(admin, r.id(), "Started by mistake");
		assertThat(service.create(admin, null, carm).id()).isNotEqualTo(r.id());
	}

	/** The review and the signature are two steps; a return takes the review back. The printed name is the signer's. */
	@Test
	void aReportIsReviewedBeforeItIsSigned() {
		jdbc.sql("UPDATE report_settings SET ulr_prefix = 'MR', signatory_name = 'A. Signatory', signatory_title = 'MSc'").update();
		SessionUser reviewer = another("TECHNICAL_MANAGER");
		ReportView r = ready(service.create(admin, null, carm));
		service.submit(admin, r.id());

		assertThat(service.get(reviewer, r.id()).actions().authorise()).isFalse();
		assertThatThrownBy(() -> service.authorise(reviewer, r.id())).hasMessageContaining("technical review");
		assertThatThrownBy(() -> service.pass(admin, r.id())).isInstanceOf(ReportExceptions.Forbidden.class);

		ReportView passed = service.pass(reviewer, r.id());
		assertThat(passed.reviewedByName()).isEqualTo(reviewer.name());
		assertThat(passed.actions().pass()).isFalse();
		assertThat(passed.actions().authorise()).isTrue();
		assertThat(passed.ulr()).isNull();

		service.returnToEngineer(reviewer, r.id(), "Check the kVp");
		service.submit(admin, r.id());
		assertThat(service.get(reviewer, r.id()).reviewedByName()).isNull();
		assertThatThrownBy(() -> service.authorise(reviewer, r.id())).isInstanceOf(ReportExceptions.Conflict.class);

		service.pass(reviewer, r.id());
		ReportView issued = service.authorise(reviewer, r.id());
		assertThat(issued.ulr()).startsWith("MR");
		assertThat(issued.settings().signatoryName()).isEqualTo(reviewer.name());
		assertThat(issued.settings().signatoryTitle()).isEmpty();
		assertThat(issued.settings().signatureImageId()).isNull();
	}

	@Test
	void anImpossibleReadingIsNotRatedOrSubmitted() {
		ReportView r = ready(service.create(admin, null, carm));
		tools.jackson.databind.node.ObjectNode readings = (tools.jackson.databind.node.ObjectNode) r.readings().deepCopy();
		for (String wrong : List.of("-2", "2000", "2.o")) {
			readings.putObject("lowc").put("kvp", "70").put("val", wrong.equals("2000") ? "9999999" : wrong);
			ReportView saved = service.save(admin, r.id(), service.get(admin, r.id()).rowVersion(), r.details(), readings);
			assertThat(saved.evaluation().overall()).isEqualTo(com.becq.qamanager.reports.calculation.Overall.INCOMPLETE);
			assertThatThrownBy(() -> service.submit(admin, r.id())).extracting("problems").asString()
				.contains("Low Contrast Sensitivity");
		}
	}

	/** Whoever started a report does not authorise it either, though someone else submitted it. */
	@Test
	void theCreatorDoesNotAuthoriseTheReport() {
		SessionUser creator = another("TECHNICAL_MANAGER");
		ReportView r = ready(engineer, service.create(creator, null, carm));
		service.submit(engineer, r.id());

		assertThat(service.get(creator, r.id()).actions().authorise()).isFalse();
		assertThatThrownBy(() -> service.authorise(creator, r.id())).isInstanceOf(ReportExceptions.Forbidden.class);
		assertThatThrownBy(() -> service.withdraw(viewer, r.id(), "Not needed")).isInstanceOf(ReportExceptions.NotFound.class);
	}

	@Test
	void aTestOfACancelledVisitIsNotSubmittedAndAReviewerMayWithdrawIt() {
		ReportView r = ready(service.create(admin, null, carm));
		jdbc.sql("UPDATE visit SET cancelled_at = now(), cancel_reason = 'Hospital closed' WHERE id = :id")
			.param("id", visit).update();

		assertThatThrownBy(() -> service.submit(admin, r.id())).isInstanceOf(ReportExceptions.Conflict.class);
		assertThatThrownBy(() -> service.save(admin, r.id(), r.rowVersion(), r.details(), r.readings()))
			.isInstanceOf(ReportExceptions.Forbidden.class);
		assertThat(service.get(admin, r.id()).actions().withdraw()).isTrue();
		assertThat(service.withdraw(admin, r.id(), "Visit cancelled").status()).isEqualTo(ReportStatus.WITHDRAWN);
	}

	/** A report has its number from the start and is never deleted: withdrawn, it stays with its number and reason. */
	@Test
	void aNumberedReportIsWithdrawnNotDeleted() {
		jdbc.sql("UPDATE visit SET engineer_id = :e WHERE id = :id").param("e", engineer.id()).param("id", visit).update();
		ReportView r = ready(engineer, service.create(engineer, null, carm));
		service.submit(engineer, r.id());
		service.returnToEngineer(admin, r.id(), "Wrong instrument");

		ReportView withdrawn = service.withdraw(engineer, r.id(), "Test repeated on a new sheet");

		assertThat(withdrawn.status()).isEqualTo(ReportStatus.WITHDRAWN);
		assertThat(withdrawn.qaNo()).isEqualTo(r.qaNo());
		assertThat(withdrawn.withdrawnReason()).isEqualTo("Test repeated on a new sheet");
		assertThat(withdrawn.actions().withdraw()).isFalse();
		assertThat(withdrawn.actions().edit()).isFalse();
		assertThatThrownBy(() -> service.submit(engineer, r.id())).isInstanceOf(ReportExceptions.Conflict.class);
		assertThatThrownBy(() -> service.withdraw(engineer, r.id(), "Again")).isInstanceOf(ReportExceptions.Conflict.class);
		assertThat(service.list(admin, QaReportService.Tab.CLOSED, null, r.qaNo(), 0, 25).items())
			.extracting(ReportRepository.Summary::id).containsExactly(r.id());
		assertThat(service.list(admin, QaReportService.Tab.DRAFTS, null, r.qaNo(), 0, 25).items()).isEmpty();
		assertThat(service.list(viewer, QaReportService.Tab.CLOSED, null, r.qaNo(), 0, 25).items()).isEmpty();
	}

	@Test
	void anIssuedReportIsNotWithdrawn() {
		long id = service.create(admin, null, carm).id();
		issue(id, "UW-" + tag, "2026-02-01", "ISSUED");
		assertThat(service.get(admin, id).actions().withdraw()).isFalse();
		assertThatThrownBy(() -> service.withdraw(admin, id, "Issued in error")).isInstanceOf(ReportExceptions.Conflict.class);
	}

	@Test
	void aVisitCancelledAfterSubmitStopsTheIssue() {
		SessionUser reviewer = another("TECHNICAL_MANAGER");
		ReportView r = ready(service.create(admin, null, carm));
		service.submit(admin, r.id());
		jdbc.sql("UPDATE visit SET cancelled_at = now(), cancel_reason = 'Hospital closed' WHERE id = :id")
			.param("id", visit).update();
		assertThatThrownBy(() -> service.authorise(reviewer, r.id())).isInstanceOf(ReportExceptions.Conflict.class);
		assertThat(service.get(admin, r.id()).ulr()).isNull();
	}

	/** Who tested a report may not also authorise it, whatever their role. */
	@Test
	void theTesterDoesNotAuthoriseTheirOwnReport() {
		for (String role : List.of("ADMIN", "TECHNICAL_MANAGER")) {
			SessionUser tester = another(role);
			jdbc.sql("UPDATE visit SET engineer_id = :e WHERE id = :id").param("e", tester.id()).param("id", visit).update();
			ReportView r = ready(tester, service.create(tester, null, carm));
			service.submit(tester, r.id());

			ReportView seen = service.get(tester, r.id());
			assertThat(seen.actions().review()).isTrue();
			assertThat(seen.actions().authorise()).isFalse();
			assertThatThrownBy(() -> service.authorise(tester, r.id())).isInstanceOf(ReportExceptions.Forbidden.class);
			assertThat(service.get(tester, r.id()).ulr()).isNull();
			assertThat(service.get(another("ADMIN"), r.id()).actions().pass()).isTrue();
			service.returnToEngineer(tester, r.id(), "Recheck");
			service.withdraw(tester, r.id(), "Done again");
		}
	}

	/** After a machine's issued report failed, its next test is the retest and the two name each other. */
	@Test
	void aRetestNamesTheFailedReport() {
		long failed = service.create(admin, null, carm).id();
		issue(failed, "UF-" + tag, "2026-02-01", "ISSUED");
		jdbc.sql("UPDATE qa_report SET overall = 'FAIL' WHERE id = :id").param("id", failed).update();

		ReportView retest = service.create(admin, null, carm);

		assertThat(retest.retestOf()).isEqualTo(failed);
		assertThat(retest.retestOfUlr()).isEqualTo("UF-" + tag);
		assertThat(service.get(admin, failed).retests()).extracting(ReportRepository.Retest::id).containsExactly(retest.id());
		assertThat(service.get(viewer, failed).retests()).isEmpty();
		assertThat(service.create(admin, null, otherCarm).retestOf()).isNull();
	}

	@Test
	void aTestAfterAPassIsNotARetest() {
		long passed = service.create(admin, null, carm).id();
		issue(passed, "UP-" + tag, "2026-02-01", "ISSUED");
		assertThat(service.create(admin, null, carm).retestOf()).isNull();
	}

	@Test
	void aReassignedTestIsSubmittedUnderTheNewEngineersName() {
		ReportView r = ready(service.create(admin, null, carm));
		jdbc.sql("UPDATE visit SET engineer_id = :e WHERE id = :id").param("e", engineer.id()).param("id", visit).update();

		ReportView submitted = service.submit(engineer, r.id());

		assertThat(submitted.details().engineerName()).isEqualTo("mr-engineer-" + tag.toLowerCase());
	}

	/** Saved with everything a submit needs: a test date, an instrument in calibration and one passing test. */
	private ReportView ready(ReportView r) {
		return ready(admin, r);
	}

	private ReportView ready(SessionUser tester, ReportView r) {
		long meter = jdbc.sql("SELECT id FROM instrument WHERE serial_no = 'M-' || :tag").param("tag", tag)
			.query(Long.class).optional()
			.orElseGet(() -> jdbc.sql("""
					INSERT INTO instrument (name, instrument_type, make, serial_no, valid_until)
					VALUES ('Meter ' || :tag, 'Meter', 'RTI', 'M-' || :tag, CURRENT_DATE + 30) RETURNING id""")
				.param("tag", tag).query(Long.class).single());
		ReportDetails d = r.details();
		ReportDetails filled = new ReportDetails(d.requestNo(), d.requestDate(), d.customerName(), d.customerAddress(),
				d.customerGstin(), d.contactName(), d.contactPhone(), d.contactDesignation(), d.contactEmail(), d.make(),
				d.model(), d.equipmentId(), d.serialNo(), d.maxKvp(), d.maxMas(), LocalDate.now(java.time.ZoneId.of("Asia/Kolkata")),
				d.engineerName(), d.engineerDesignation(), d.temperature(), d.humidity(), d.placeOfSupply(),
				d.workingCondition(), d.remarks(), List.of(new ReportDetails.Instrument(null, null, null, null, null, meter)));
		tools.jackson.databind.node.ObjectNode readings = (tools.jackson.databind.node.ObjectNode) r.readings().deepCopy();
		List.copyOf(readings.propertyNames()).forEach(key -> readings.putObject(key).put("na", "Not feasible"));
		readings.putObject("lowc").put("kvp", "70").put("val", "2");
		return service.save(tester, r.id(), r.rowVersion(), filled, readings);
	}

	@Test
	void choicesOfferOnlyInstrumentsInCalibration() {
		jdbc.sql("""
				INSERT INTO instrument (name, instrument_type, make, serial_no, valid_until) VALUES
				  ('Old meter ' || :tag, 'Meter', 'RTI', 'OLD-' || :tag, CURRENT_DATE - 1),
				  ('Undated meter ' || :tag, 'Meter', 'RTI', 'ND-' || :tag, NULL),
				  ('Good meter ' || :tag, 'Meter', 'RTI', 'OK-' || :tag, CURRENT_DATE + 30)""")
			.param("tag", tag).update();
		assertThat(controller.choices(admin, Modality.CARM).instruments()).extracting(ReportChoices.Instrument::serialNo)
			.contains("OK-" + tag).doesNotContain("OLD-" + tag, "ND-" + tag);
	}

	@Test
	void theQrShowsOnlyThisMachinesCurrentIssuedReportsLatestFirstTwoAtMost() {
		// One machine has one open test at a time, so each is issued before the next is started.
		long oldest = service.create(admin, null, carm).id();
		issue(oldest, "U1-" + tag, "2022-01-10", "ISSUED");
		long middle = service.create(admin, null, carm).id();
		issue(middle, "U2-" + tag, "2024-01-10", "ISSUED");
		long latest = service.create(admin, null, carm).id();
		issue(latest, "U3-" + tag, "2026-01-10", "ISSUED");
		long superseded = service.create(admin, null, carm).id();
		issue(superseded, "U4-" + tag, "2026-06-10", "SUPERSEDED");
		long draft = service.create(admin, null, carm).id();
		long other = service.create(admin, null, otherCarm).id();
		issue(other, "U5-" + tag, "2026-07-10", "ISSUED");

		QaReportService.MachineReports shown = service.machineReports(viewer, carm, 2);
		assertThat(shown.machine().serialNo()).isEqualTo("SN" + tag + "1");
		List<Long> ids = shown.reports().stream().map(ReportView::id).toList();
		assertThat(ids).containsExactly(latest, middle);
		assertThat(shown.reports()).allSatisfy(v -> {
			assertThat(v.status()).isEqualTo(ReportStatus.ISSUED);
			assertThat(v.equipmentId()).isEqualTo(carm);
			assertThat(v.actions().edit()).isFalse();
		});
		assertThat(ids).doesNotContain(draft, other, superseded);
	}

	@Test
	void anAmendmentStaysOnTheSameMachine() {
		long id = service.create(admin, null, carm).id();
		issue(id, "UA-" + tag, "2026-02-01", "ISSUED");
		ReportView amendment = service.amend(admin, id, "Typo in the model");
		assertThat(amendment.equipmentId()).isEqualTo(carm);
	}

	/** A withdrawn amendment keeps its number; the next amendment of the same issue gets its own. */
	@Test
	void anAmendmentAfterAWithdrawnOneGetsANewNumber() {
		long id = service.create(admin, null, carm).id();
		issue(id, "UN-" + tag, "2026-02-01", "ISSUED");
		ReportView first = service.amend(admin, id, "Typo in the model");
		service.withdraw(admin, first.id(), "Not needed");

		ReportView second = service.amend(admin, id, "Typo in the make");

		assertThat(second.qaNo()).isEqualTo(first.qaNo() + "-2");
		assertThat(service.get(admin, first.id()).status()).isEqualTo(ReportStatus.WITHDRAWN);
	}

	/** The front page takes the client's primary contact from the CRM; the letterhead the Company profile's GSTIN and NABL no. */
	@Test
	void frontPageTakesThePrimaryContactAndTheCompanyProfile() {
		jdbc.sql("""
				INSERT INTO client_contact (client_id, name, designation, phone, email, is_primary)
				VALUES (:client, 'Mr Ayyappan', 'MD', '9003695883', 'md@hospital.test', TRUE)""").param("client", hospital).update();
		jdbc.sql("UPDATE accounts_profile SET gstin = '33ABCFB1661P1ZE', nabl_certificate = 'NABLT0926TN19488' WHERE id = 1").update();

		ReportView r = service.create(admin, null, carm);

		assertThat(r.details().contactName()).isEqualTo("Mr Ayyappan");
		assertThat(r.details().contactDesignation()).isEqualTo("MD");
		assertThat(r.details().contactPhone()).isEqualTo("9003695883");
		assertThat(r.details().contactEmail()).isEqualTo("md@hospital.test");
		assertThat(r.settings().companyGstin()).isEqualTo("33ABCFB1661P1ZE");
		assertThat(r.settings().nablCertificate()).isEqualTo("NABLT0926TN19488");
	}

	/** A letterhead address, phone or email left blank in Report settings is taken from the Company profile. */
	@Test
	void blankLetterheadContactComesFromTheCompanyProfile() {
		jdbc.sql("UPDATE accounts_profile SET address = 'Door No 44-B, Coimbatore', phone = '90481 11490', email = 'office@becq.test' WHERE id = 1").update();
		jdbc.sql("UPDATE report_settings SET company_address = '', company_phone = '', company_email = 'reports@becq.test' WHERE id = 1").update();

		ReportView r = service.create(admin, null, carm);

		assertThat(r.settings().companyAddress()).isEqualTo("Door No 44-B, Coimbatore");
		assertThat(r.settings().companyPhone()).isEqualTo("90481 11490");
		assertThat(r.settings().companyEmail()).isEqualTo("reports@becq.test");
	}

	@Test
	void anUnknownMachineHasNoReportsPage() {
		assertThatThrownBy(() -> service.machineReports(viewer, 999_999_999L, 2)).isInstanceOf(ReportExceptions.NotFound.class);
	}

	@Autowired
	ReportController controller;

	/** The form's drop-downs: the register's machines of the test's type only (in service), and only for testers. */
	@Test
	void choicesOfferTheRegistersMachinesOfTheType() {
		long retired = machine(jdbc.sql("SELECT client_id FROM equipment WHERE id = :id").param("id", carm).query(Long.class).single(),
				"C_ARM", "3", "IN_SERVICE");
		jdbc.sql("""
				UPDATE equipment SET status = 'DECOMMISSIONED', decommissioned_on = CURRENT_DATE,
				    decommission_reason = 'Replaced by a new unit' WHERE id = :id""").param("id", retired).update();
		ReportChoices.Choices c = controller.choices(admin, Modality.CARM);
		assertThat(c.machines()).extracting(ReportChoices.Machine::serialNo).contains("SN" + tag + "1", "SN" + tag + "2")
			.doesNotContain("SN" + tag + "3");
		assertThat(c.machines()).filteredOn(m -> m.id() == carm).singleElement().satisfies(m -> {
			assertThat(m.clientName()).isEqualTo("Report Hospital " + tag);
			assertThat(m.make()).isEqualTo("Siemens");
			assertThat(m.maxKvp()).isEqualTo("110");
		});
		assertThat(c.clients()).filteredOn(k -> k.name().equals("Report Hospital " + tag)).singleElement()
			.satisfies(k -> assertThat(k.address()).isEqualTo("1 Main Road, Chennai, Tamil Nadu - 600001"));
		assertThat(controller.choices(admin, Modality.MAMMO).machines()).noneMatch(m -> m.serialNo().contains(tag));
		assertThat(c.engineers()).contains("mr-admin-" + tag.toLowerCase());
		assertThatThrownBy(() -> controller.choices(viewer, Modality.CARM)).isInstanceOf(ReportExceptions.Forbidden.class);
	}
}
