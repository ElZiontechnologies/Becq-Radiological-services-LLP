package com.becq.qamanager.compliance.aerb;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * A certificate for a machine: hospital, machine type, machine, then the machine's open ULR. The ULR becomes the
 * certificate number and the request's SRF number is kept; an expired ULR, a machine of another hospital and a
 * second certificate for the same ULR are refused.
 */
@SpringBootTest
@ActiveProfiles("test")
@Transactional
class AuthorisationMachineTest {

	private static final LocalDate FROM = LocalDate.of(2025, 1, 1);
	private static final LocalDate UNTIL = LocalDate.of(2099, 12, 31);

	@Autowired
	AuthorisationService service;

	@Autowired
	AuthorisationPicker picker;

	@Autowired
	JdbcClient jdbc;

	private SessionUser user;
	private String tag;
	private long hospital;
	private long otherHospital;
	private long carm;
	private long otherCarm;
	private long openItem;
	private long expiredItem;
	private String openUlr;
	private String srfNo;

	@BeforeEach
	void data() {
		tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
		String name = "aerbm-" + tag.toLowerCase();
		long uid = jdbc.sql("""
				INSERT INTO app_user (username, full_name, role, password_hash)
				VALUES (:name, :name, 'ADMIN', 'x') RETURNING id""").param("name", name).query(Long.class).single();
		user = new SessionUser(uid, name, name, "ADMIN");
		hospital = client("A");
		otherHospital = client("B");
		carm = machine(hospital, "C_ARM", "1");
		long carmOld = machine(hospital, "C_ARM", "2");
		otherCarm = machine(otherHospital, "C_ARM", "3");
		srfNo = "BRS/RN/T" + tag;
		long request = jdbc.sql("""
				INSERT INTO service_request (request_no, request_date, client_id) VALUES (:no, :date, :client) RETURNING id""")
			.param("no", srfNo).param("date", LocalDate.now().minusDays(10)).param("client", hospital)
			.query(Long.class).single();
		openUlr = "TC-OPEN-" + tag;
		openItem = item(request, carm, openUlr, LocalDate.now().plusYears(1));
		expiredItem = item(request, carmOld, "TC-OLD-" + tag, LocalDate.now().minusDays(1));
	}

	private long client(String suffix) {
		return jdbc.sql("""
				INSERT INTO client (client_code, name, name_norm, type, city, state, state_code)
				VALUES (:code, :name, :norm, 'HOSPITAL', 'Chennai', 'Tamil Nadu', '33') RETURNING id""")
			.param("code", "AM-" + tag + suffix).param("name", "Aerb Machine " + tag + suffix)
			.param("norm", ("aerb machine " + tag + suffix).toLowerCase())
			.query(Long.class).single();
	}

	private long machine(long client, String modality, String suffix) {
		return jdbc.sql("""
				INSERT INTO equipment (client_id, modality, serial_no, serial_norm)
				VALUES (:client, :modality, :serial, :serial) RETURNING id""")
			.param("client", client).param("modality", modality).param("serial", "SN" + tag + suffix)
			.query(Long.class).single();
	}

	private long item(long request, long equipment, String ulr, LocalDate nextDue) {
		return jdbc.sql("""
				INSERT INTO service_request_item (request_id, equipment_id, service_type, item_status, ulr_no, test_date,
				                                  next_due_date)
				VALUES (:request, :equipment, 'QA_TEST', 'REPORT_ISSUED', :ulr, :tested, :due) RETURNING id""")
			.param("request", request).param("equipment", equipment).param("ulr", ulr)
			.param("tested", nextDue.minusYears(2)).param("due", nextDue)
			.query(Long.class).single();
	}

	private AuthorisationForm form(String type) {
		return new AuthorisationForm(type, null, FROM, UNTIL, null);
	}

	@Test
	void theOpenUlrBecomesTheCertificateNumberAndTheSrfIsKept() {
		Authorisation a = service.create(form("C_ARM"), new AuthorisationLink(hospital, carm, openItem), null, null, user);
		assertThat(a.certificateNo()).isEqualTo(openUlr);
		assertThat(a.ulrNo()).isEqualTo(openUlr);
		assertThat(a.authorisationType()).isEqualTo("C_ARM");
		assertThat(a.srfNo()).isEqualTo(srfNo);
		assertThat(a.clientId()).isEqualTo(hospital);
		assertThat(a.equipmentId()).isEqualTo(carm);
		assertThat(a.machine()).contains("SN" + tag + "1");
	}

	@Test
	void anExpiredUlrIsRefused() {
		long old = jdbc.sql("SELECT equipment_id FROM service_request_item WHERE id = :id").param("id", expiredItem)
			.query(Long.class).single();
		assertRefused(new AuthorisationLink(hospital, old, expiredItem), "requestItemId");
	}

	@Test
	void theMachineMustBeTheHospitalsAndTheUlrTheMachines() {
		assertRefused(new AuthorisationLink(otherHospital, carm, openItem), "equipmentId");
		assertRefused(new AuthorisationLink(otherHospital, otherCarm, openItem), "requestItemId");
		assertRefused(new AuthorisationLink(hospital, carm, null), "requestItemId");
		assertRefused(new AuthorisationLink(null, carm, openItem), "clientId");
	}

	@Test
	void theTypeMustBeTheMachines() {
		assertThatThrownBy(() -> service.create(form("OPG"), new AuthorisationLink(hospital, carm, openItem), null, null, user))
			.isInstanceOfSatisfying(ComplianceException.class, ex -> assertThat(ex.field()).isEqualTo("authorisationType"));
	}

	@Test
	void oneCertificatePerUlr() {
		service.create(form("C_ARM"), new AuthorisationLink(hospital, carm, openItem), null, null, user);
		assertRefused(new AuthorisationLink(hospital, carm, openItem), "requestItemId");
	}

	@Test
	void editingKeepsTheMachineAndUlr() {
		Authorisation a = service.create(form("C_ARM"), new AuthorisationLink(hospital, carm, openItem), null, null, user);
		Authorisation b = service.update(a.id(), new AuthorisationForm("OPG", "SOMETHING ELSE", FROM, UNTIL.minusDays(1), "renewed"),
				null, null, user);
		assertThat(b.certificateNo()).isEqualTo(openUlr);
		assertThat(b.authorisationType()).isEqualTo("C_ARM");
		assertThat(b.ulrNo()).isEqualTo(openUlr);
		assertThat(b.equipmentId()).isEqualTo(carm);
		assertThat(b.validUntil()).isEqualTo(UNTIL.minusDays(1));
		assertThat(b.remarks()).isEqualTo("renewed");
	}

	@Test
	void thePickerOffersOnlyOpenUlrsAndMarksCertifiedOnes() {
		@SuppressWarnings("unchecked")
		List<Map<String, Object>> machines = (List<Map<String, Object>>) picker.machines(hospital).get("machines");
		assertThat(machines).hasSize(2);
		Map<String, Object> open = machines.stream().filter(m -> m.get("id").equals(carm)).findFirst().orElseThrow();
		assertThat(open.get("srfNo")).isEqualTo(srfNo);
		@SuppressWarnings("unchecked")
		List<Map<String, Object>> ulrs = (List<Map<String, Object>>) open.get("ulrs");
		assertThat(ulrs).singleElement().satisfies(u -> {
			assertThat(u.get("ulrNo")).isEqualTo(openUlr);
			assertThat(u.get("certified")).isEqualTo(false);
		});
		Map<String, Object> old = machines.stream().filter(m -> !m.get("id").equals(carm)).findFirst().orElseThrow();
		assertThat((List<?>) old.get("ulrs")).isEmpty();

		service.create(form("C_ARM"), new AuthorisationLink(hospital, carm, openItem), null, null, user);
		@SuppressWarnings("unchecked")
		List<Map<String, Object>> again = (List<Map<String, Object>>) picker.machines(hospital).get("machines");
		@SuppressWarnings("unchecked")
		Map<String, Object> first = ((List<Map<String, Object>>) again.stream().filter(m -> m.get("id").equals(carm))
			.findFirst().orElseThrow().get("ulrs")).get(0);
		assertThat(first.get("certified")).isEqualTo(true);
	}

	@Test
	void aCertificateWithoutAMachineStillWorks() {
		Authorisation a = service.create(new AuthorisationForm("OPG", "LEG-" + tag, FROM, UNTIL, null), null, null, user);
		assertThat(a.ulrNo()).isNull();
		assertThat(a.certificateNo()).isEqualTo("LEG-" + tag);
		Authorisation b = service.update(a.id(), new AuthorisationForm("CBCT", "LEG2-" + tag, FROM, UNTIL, null), null, null, user);
		assertThat(b.certificateNo()).isEqualTo("LEG2-" + tag);
		assertThat(b.authorisationType()).isEqualTo("CBCT");
	}

	private void assertRefused(AuthorisationLink link, String field) {
		assertThatThrownBy(() -> service.create(form("C_ARM"), link, null, null, user))
			.isInstanceOfSatisfying(ComplianceException.class, ex -> assertThat(ex.field()).isEqualTo(field));
	}
}
