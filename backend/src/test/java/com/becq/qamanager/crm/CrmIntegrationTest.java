package com.becq.qamanager.crm;

import static org.assertj.core.api.Assertions.catchThrowableOfType;

import java.sql.Connection;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

import javax.sql.DataSource;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.client.ClientForm;
import com.becq.qamanager.crm.client.ClientService;
import com.becq.qamanager.crm.client.ClientTimelineService;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Today;
import com.becq.qamanager.crm.equipment.EquipmentForm;
import com.becq.qamanager.crm.equipment.EquipmentService;
import com.becq.qamanager.crm.service.ServiceRequestService;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.BeforeEach;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.flyway.autoconfigure.FlywayMigrationStrategy;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.support.TransactionTemplate;

/** Runs the real application against a real PostgreSQL. Today is fixed at 29 Nov 2026, as in the PRD examples. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@Import(CrmIntegrationTest.Config.class)
abstract class CrmIntegrationTest {

	static final LocalDate TODAY = LocalDate.of(2026, 11, 29);
	static final String PASSWORD = "river-lamp-copper-71";

	@TestConfiguration
	static class Config {

		@Bean
		FlywayMigrationStrategy freshSchema(DataSource dataSource) {
			return flyway -> {
				try (Connection connection = dataSource.getConnection()) {
					// Never wipe a database that is not meant for tests.
					if (!connection.getCatalog().endsWith("_test")) {
						throw new IllegalStateException("The test database name must end in _test");
					}
				}
				catch (SQLException ex) {
					throw new IllegalStateException("The test database is not reachable. See application-test.yml", ex);
				}
				flyway.clean();
				flyway.migrate();
			};
		}

		@Bean
		@Primary
		Today fixedToday() {
			return new Today() {
				@Override
				public LocalDate date() {
					return TODAY;
				}
			};
		}
	}

	@Autowired
	JdbcClient jdbc;

	@Autowired
	PasswordEncoder passwordEncoder;

	@Autowired
	ClientService clients;

	@Autowired
	ClientTimelineService timelines;

	@Autowired
	EquipmentService equipment;

	@Autowired
	ServiceRequestService requests;

	@Autowired
	TransactionTemplate transactions;

	SessionUser admin;
	SessionUser engineer;
	SessionUser accounts;
	SessionUser viewer;

	@BeforeEach
	void emptyTables() {
		jdbc.sql("""
				TRUNCATE crm_audit, client_activity, service_request_note, service_request_item, service_request, equipment_tube_history,
				         equipment, client_site, client_contact, client, pin_code, auth_audit, app_user
				RESTART IDENTITY CASCADE""").update();
		jdbc.sql("UPDATE number_series SET next_number = 1").update();
		String hash = passwordEncoder.encode(PASSWORD);
		admin = user("admin", "ADMIN", hash);
		engineer = user("engineer", "ENGINEER", hash);
		accounts = user("accounts", "ACCOUNTS", hash);
		viewer = user("viewer", "VIEWER", hash);
	}

	private SessionUser user(String username, String role, String hash) {
		long id = jdbc.sql("""
				INSERT INTO app_user (username, full_name, role, password_hash)
				VALUES (:username, :username, :role, :hash)
				RETURNING id""")
			.param("username", username)
			.param("role", role)
			.param("hash", hash)
			.query(Long.class)
			.single();
		return new SessionUser(id, username, username, role);
	}

	/* ---------- Builders ---------- */

	static ClientForm clientForm(String name, String city, String state, String gstin, ClientForm.Contact... contacts) {
		return new ClientForm(name, "HOSPITAL", null, null, null, city, null, state, null, gstin, null, null, null, null,
				null, null, null, List.of(contacts));
	}

	static ClientForm.Contact contact(String name, boolean primary) {
		return new ClientForm.Contact(name, null, null, null, primary, null);
	}

	long client(String name) {
		return (long) clients.create(clientForm(name, "Coimbatore", "Tamil Nadu", null), admin).get("id");
	}

	/** A client with a GSTIN, which an invoice with GST needs. */
	long invoiceClient(String name) {
		return (long) clients.create(clientForm(name, "Coimbatore", "Tamil Nadu", "33AABCK1234F1Z6"), admin).get("id");
	}

	static EquipmentForm machineForm(long clientId, String modality, String serial, String lastQa) {
		return machineForm(clientId, modality, serial, lastQa, null, "IN_SERVICE");
	}

	static EquipmentForm machineForm(long clientId, String modality, String serial, String lastQa, String tube,
			String status) {
		return new EquipmentForm(clientId, null, modality, "Siemens", "Cios", serial, null, "NOT_YET_APPLIED", null, tube,
				null, null, null, null, null, null, lastQa == null ? null : LocalDate.parse(lastQa), 24, status);
	}

	long machine(long clientId, String serial, String lastQa) {
		return equipment.create(machineForm(clientId, "C_ARM", serial, lastQa), admin);
	}

	long request(long clientId, long... machineIds) {
		return (long) raise(clientId, TODAY, machineIds).get("id");
	}

	/** Pending work as the app makes it: from an approved SRF. */
	Map<String, Object> raise(long clientId, LocalDate date, long... machineIds) {
		return transactions.execute(status -> requests.createForApprovedSrf(clientId, date,
				Arrays.stream(machineIds).boxed().toList(), null, admin));
	}

	/* ---------- Reading back ---------- */

	String requestStatus(long id) {
		return (String) requests.get(id).get("status");
	}

	long itemId(long requestId, int index) {
		return (long) items(requests.get(requestId)).get(index).get("id");
	}

	@SuppressWarnings("unchecked")
	static List<Map<String, Object>> items(Map<String, Object> response) {
		return (List<Map<String, Object>>) response.get("items");
	}

	/** A hospital's timeline events, newest first. */
	List<Map<String, Object>> events(long clientId) {
		return items(timelines.timeline(clientId));
	}

	long count(String table) {
		// Only called with table names written in the tests.
		return jdbc.sql("SELECT count(*) FROM " + table).query(Long.class).single();
	}

	static ApiException refused(ThrowingCallable call) {
		ApiException ex = catchThrowableOfType(ApiException.class, call);
		if (ex == null) {
			throw new AssertionError("Expected the change to be refused");
		}
		return ex;
	}
}
