package com.becq.qamanager.vault;

import java.nio.charset.StandardCharsets;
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
	VaultCrypto crypto;

	private final String tag = UUID.randomUUID().toString().substring(0, 8);

	private long client() {
		return jdbc.sql("""
				INSERT INTO client (client_code, name, name_norm, type, city, state, state_code, elora_institute_id)
				VALUES (:code, :name, :name, 'HOSPITAL', 'Coimbatore', 'Tamil Nadu', '33', :elora) RETURNING id""")
			.param("code", "V-" + tag)
			.param("name", "Vault Hospital " + tag)
			.param("elora", "ELORA-" + tag)
			.query(Long.class)
			.single();
	}

	private long machine(long clientId) {
		return jdbc.sql("""
				INSERT INTO equipment (client_id, modality, serial_no, serial_norm, aerb_equipment_id)
				VALUES (:client, 'C_ARM', :serial, :serial, :aerb) RETURNING id""")
			.param("client", clientId)
			.param("serial", "SN-" + tag)
			.param("aerb", "AERB-" + tag)
			.query(Long.class)
			.single();
	}

	private static CredentialForm form(Long clientId, Long equipmentId, String password) {
		return new CredentialForm(clientId, equipmentId, "AERB_ELORA", "https://elora.aerb.gov.in", " user ", password, null);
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

		credentials.update(admin, id, form(null, null, ""), HERE);
		assertThat(saved(id)).isEqualTo(password);
		String changed = UUID.randomUUID().toString();
		credentials.update(admin, id, form(null, null, changed), HERE);
		assertThat(saved(id)).isEqualTo(changed);

		assertThat(credentials.logins(tag, 1).items()).singleElement()
			.satisfies(c -> assertThat(c.username()).isEqualTo("user"));
		assertThat(credentials.client(clientId).machines()).singleElement()
			.satisfies(m -> assertThat(m.aerbEquipmentId()).isEqualTo("AERB-" + tag));

		credentials.delete(admin, id, HERE);
		assertThat(credentials.logins(tag, 1).items()).isEmpty();
		assertThat(jdbc.sql("SELECT count(*) FROM vault_audit WHERE credential_id = :id AND client_id = :client")
			.param("id", id)
			.param("client", clientId)
			.query(Long.class)
			.single()).isEqualTo(4);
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
	void onlyAnAdminChangesLoginsAndLinksMustBeWebAddresses() {
		SessionUser admin = user("ADMIN");
		SessionUser viewer = user("VIEWER");
		long clientId = client();
		String password = UUID.randomUUID().toString();
		assertThat(refused(() -> credentials.create(viewer, form(clientId, null, password), HERE)))
			.isEqualTo(HttpStatus.FORBIDDEN);
		assertThat(refused(() -> credentials.create(admin,
				new CredentialForm(clientId, null, "PACS_RIS", "javascript:alert(1)", "u", password, null), HERE)))
			.isEqualTo(HttpStatus.BAD_REQUEST);
		assertThat(refused(() -> credentials.create(admin, form(clientId, null, ""), HERE))).isEqualTo(HttpStatus.BAD_REQUEST);
		assertThat(refused(() -> credentials.create(admin,
				new CredentialForm(clientId, null, "EMAIL", null, "u", password, null), HERE)))
			.isEqualTo(HttpStatus.BAD_REQUEST);
	}
}
