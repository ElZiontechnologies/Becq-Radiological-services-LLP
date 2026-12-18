package com.becq.qamanager.vault;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.becq.qamanager.auth.SessionUser;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;

import static org.assertj.core.api.Assertions.assertThat;

class CredentialServiceTest extends VaultTestSupport {

	@Autowired
	CredentialService credentials;

	@Autowired
	CredentialImportService imports;

	@Autowired
	VaultCrypto crypto;

	private final String tag = UUID.randomUUID().toString().substring(0, 8);

	private long client() {
		return jdbc.sql("""
				INSERT INTO client (client_code, name, name_norm, type, city, state, state_code, elora_institute_id)
				VALUES (:code, :name, lower(:name), 'HOSPITAL', 'Coimbatore', 'Tamil Nadu', '33', :elora) RETURNING id""")
			.param("code", "V-" + tag)
			.param("name", "Vault Hospital " + tag)
			.param("elora", "ELORA-" + tag)
			.query(Long.class)
			.single();
	}

	private long machine(long clientId) {
		return jdbc.sql("""
				INSERT INTO equipment (client_id, modality, serial_no, serial_norm, aerb_equipment_id)
				VALUES (:client, 'C_ARM', :serial, upper(replace(:serial, '-', '')), :aerb) RETURNING id""")
			.param("client", clientId)
			.param("serial", "SN-" + tag)
			.param("aerb", "AERB-" + tag)
			.query(Long.class)
			.single();
	}

	private static CredentialForm form(Long clientId, Long equipmentId, String password) {
		return new CredentialForm(clientId, equipmentId, " user ", password);
	}

	private String saved(long id) {
		byte[] sealed = jdbc.sql("SELECT password_enc FROM vault_credential WHERE id = :id")
			.param("id", id)
			.query(byte[].class)
			.single();
		return new String(crypto.decrypt(sealed, "password:" + id), StandardCharsets.UTF_8);
	}

	@Test
	void keepsThePasswordEncryptedAndAsTyped() {
		SessionUser admin = user("ADMIN");
		long clientId = client();
		long machineId = machine(clientId);
		String password = " " + UUID.randomUUID() + " ";

		long id = credentials.create(admin, form(clientId, machineId, password), HERE);
		assertThat(saved(id)).isEqualTo(password);

		String changed = UUID.randomUUID().toString();
		credentials.updatePassword(admin, id, changed, HERE);
		assertThat(saved(id)).isEqualTo(changed);
		credentials.updateUsername(admin, id, " new.user ", HERE);

		assertThat(credentials.logins(tag, 1).items()).singleElement().satisfies(c -> {
			assertThat(c.username()).isEqualTo("new.user");
			assertThat(c.portal()).isEqualTo("AERB_ELORA");
			assertThat(c.loginUrl()).isEqualTo("https://elora.aerb.gov.in/ELORA/populateLoginAction.htm");
		});
		assertThat(credentials.client(clientId).machines()).singleElement()
			.satisfies(m -> assertThat(m.aerbEquipmentId()).isEqualTo("AERB-" + tag));
		assertThat(jdbc.sql("SELECT count(*) FROM vault_audit WHERE credential_id = :id AND client_id = :client")
			.param("id", id)
			.param("client", clientId)
			.query(Long.class)
			.single()).isEqualTo(3);
	}

	@Test
	void listsAndRevealsASavedLogin() {
		SessionUser admin = user("ADMIN");
		long clientId = client();
		String password = UUID.randomUUID().toString();
		long id = credentials.create(admin, form(clientId, machine(clientId), password), HERE);

		assertThat(credentials.logins("sn-" + tag, 1).items()).singleElement()
			.satisfies(row -> assertThat(row.aerbEquipmentId()).isEqualTo("AERB-" + tag));
		assertThat(credentials.reveal(user("VIEWER"), id, CredentialService.Use.COPY, HERE)).isEqualTo(password);
		assertThat(jdbc.sql("SELECT count(*) FROM vault_audit WHERE credential_id = :id AND action = 'PASSWORD_COPIED'")
			.param("id", id)
			.query(Long.class)
			.single()).isEqualTo(1);
	}

	@Test
	void findsALoginByClientSerialAndRegistrationId() {
		long clientId = client();
		long id = credentials.create(user("ADMIN"), form(clientId, machine(clientId), UUID.randomUUID().toString()), HERE);
		for (String q : new String[] {"vault hospital " + tag, "sn-" + tag, "AERB-" + tag, "ELORA-" + tag}) {
			assertThat(credentials.logins(q, 1).items()).extracting(CredentialService.LoginRow::id).containsExactly(id);
		}
		assertThat(credentials.logins("%" + tag, 1).items()).isEmpty();
		assertThat(credentials.clients()).extracting(CredentialService.ClientOption::id).contains(clientId);
	}

	@Test
	void onlyAnAdminChangesLoginsAndNothingBlankIsSaved() {
		SessionUser admin = user("ADMIN");
		SessionUser viewer = user("VIEWER");
		long clientId = client();
		String password = UUID.randomUUID().toString();
		assertThat(refused(() -> credentials.create(viewer, form(clientId, null, password), HERE)))
			.isEqualTo(HttpStatus.FORBIDDEN);
		assertThat(refused(() -> credentials.create(admin, form(clientId, null, ""), HERE))).isEqualTo(HttpStatus.BAD_REQUEST);
		assertThat(refused(() -> credentials.create(admin, new CredentialForm(clientId, null, "  ", password), HERE)))
			.isEqualTo(HttpStatus.BAD_REQUEST);

		long id = credentials.create(admin, form(clientId, null, password), HERE);
		assertThat(refused(() -> credentials.updatePassword(viewer, id, "x", HERE))).isEqualTo(HttpStatus.FORBIDDEN);
		assertThat(refused(() -> credentials.updateUsername(viewer, id, "x", HERE))).isEqualTo(HttpStatus.FORBIDDEN);
		assertThat(refused(() -> credentials.updatePassword(admin, id, "", HERE))).isEqualTo(HttpStatus.BAD_REQUEST);
		assertThat(refused(() -> credentials.updateUsername(admin, id, " ", HERE))).isEqualTo(HttpStatus.BAD_REQUEST);
		assertThat(saved(id)).isEqualTo(password);
	}

	/** Only registered clients and machines take a login; a saved one takes the file's password only when asked. */
	@Test
	@SuppressWarnings("unchecked")
	void importsLoginsFromExcelRows() {
		SessionUser admin = user("ADMIN");
		long machineId = machine(client());
		String name = "Vault Hospital " + tag;
		String password = "a  b " + UUID.randomUUID();
		Map<String, String> first = Map.of("client", name.toUpperCase(), "serial", "sn " + tag, "username", "one", "password", password);
		List<Map<String, String>> rows = List.of(first, Map.of("client", "", "elora", "elora-" + tag, "username", "two", "password", "p"),
				first, Map.of("client", "Nobody " + tag, "username", "x", "password", "p"),
				Map.of("client", "Other name", "elora", "ELORA-" + tag, "username", "x", "password", "p"),
				Map.of("client", name, "serial", "NONE", "username", "x", "password", "p"), Map.of("client", name, "username", "x"));
		for (boolean dryRun : new boolean[] { true, false }) {
			Map<String, Object> answer = imports.importRows(admin, rows, dryRun, HERE);
			assertThat((List<Map<String, Object>>) answer.get("rows")).extracting(r -> r.get("ok"))
				.containsExactly(true, true, false, false, false, false, false);
			assertThat(answer.toString()).doesNotContain(password);
			assertThat(credentials.logins(tag, 1).items()).hasSize(dryRun ? 0 : 2);
		}
		CredentialService.LoginRow one = credentials.logins(tag, 1).items().stream().filter(c -> c.username().equals("one")).findFirst().orElseThrow();
		assertThat(one.equipmentId()).isEqualTo(machineId);
		assertThat(saved(one.id())).isEqualTo(password);

		Map<String, String> changed = new java.util.HashMap<>(first);
		changed.put("password", "new");
		assertThat(imports.importRows(admin, List.of(changed), false, HERE)).containsEntry("duplicates", 1).containsEntry("imported", 0);
		assertThat(saved(one.id())).isEqualTo(password);
		changed.put("_mode", "update");
		assertThat(imports.importRows(admin, List.of(changed), false, HERE)).containsEntry("updated", 1);
		assertThat(saved(one.id())).isEqualTo("new");
		assertThat(refused(() -> imports.importRows(user("VIEWER"), rows, true, HERE))).isEqualTo(HttpStatus.FORBIDDEN);
	}

	@Test
	void onlyAnAdminDeletesALoginAndItIsAudited() {
		SessionUser admin = user("ADMIN");
		long clientId = client();
		long id = credentials.create(admin, form(clientId, null, UUID.randomUUID().toString()), HERE);

		assertThat(refused(() -> credentials.delete(user("VIEWER"), id, HERE))).isEqualTo(HttpStatus.FORBIDDEN);
		credentials.delete(admin, id, HERE);

		assertThat(credentials.logins(tag, 1).items()).isEmpty();
		assertThat(jdbc.sql("SELECT count(*) FROM vault_audit WHERE credential_id = :id AND action = 'CREDENTIAL_DELETED'")
			.param("id", id)
			.query(Long.class)
			.single()).isEqualTo(1);
	}
}
