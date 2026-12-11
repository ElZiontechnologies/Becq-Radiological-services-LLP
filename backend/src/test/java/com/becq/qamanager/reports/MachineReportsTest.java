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
	private long carm;
	private long otherCarm;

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
		long hospital = jdbc.sql("""
				INSERT INTO client (client_code, name, name_norm, type, address, city, state, state_code, pin, gstin)
				VALUES (:code, :name, :norm, 'HOSPITAL', '1 Main Road', 'Chennai', 'Tamil Nadu', '33', '600001', NULL)
				RETURNING id""")
			.param("code", "MR-" + tag).param("name", "Report Hospital " + tag).param("norm", "report hospital " + tag.toLowerCase())
			.query(Long.class).single();
		carm = machine(hospital, "C_ARM", "1", "IN_SERVICE");
		otherCarm = machine(hospital, "C_ARM", "2", "IN_SERVICE");
	}

	private SessionUser user(String role) {
		String name = "mr-" + role.toLowerCase() + "-" + tag.toLowerCase();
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
		assertThat(saved.details().engineerName()).isEqualTo("Ravi");
	}

	@Test
	void aTestNotFromAMachineIsUnchanged() {
		ReportView r = service.create(admin, Modality.CARM, null);
		assertThat(r.equipmentId()).isNull();
		assertThat(r.details().customerName()).isNull();
	}

	@Test
	void theQrShowsOnlyThisMachinesCurrentIssuedReportsLatestFirstTwoAtMost() {
		long oldest = service.create(admin, null, carm).id();
		long middle = service.create(admin, null, carm).id();
		long latest = service.create(admin, null, carm).id();
		long superseded = service.create(admin, null, carm).id();
		long draft = service.create(admin, null, carm).id();
		long other = service.create(admin, null, otherCarm).id();
		issue(oldest, "U1-" + tag, "2022-01-10", "ISSUED");
		issue(middle, "U2-" + tag, "2024-01-10", "ISSUED");
		issue(latest, "U3-" + tag, "2026-01-10", "ISSUED");
		issue(superseded, "U4-" + tag, "2026-06-10", "SUPERSEDED");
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
