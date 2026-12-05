package com.becq.qamanager.compliance.aerb;

import java.time.LocalDate;
import java.util.UUID;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceException;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The AERB and SRF certificates share one table, so each list must show only its own. */
@SpringBootTest
@ActiveProfiles("test")
class CertificateKindsTest {

	@Autowired
	AuthorisationService service;

	@Autowired
	JdbcClient jdbc;

	private SessionUser admin() {
		String name = "cert-" + UUID.randomUUID().toString().substring(0, 8);
		long id = jdbc.sql("""
				INSERT INTO app_user (username, full_name, role, password_hash)
				VALUES (:name, :name, 'ADMIN', 'x') RETURNING id""").param("name", name).query(Long.class).single();
		return new SessionUser(id, name, name, "ADMIN");
	}

	private static AuthorisationForm form(String no) {
		return new AuthorisationForm("C_ARM", no, LocalDate.of(2025, 1, 1), LocalDate.of(2099, 12, 31), null);
	}

	@Test
	void eachKindListsAndChangesOnlyItsOwn() {
		SessionUser user = admin();
		String no = UUID.randomUUID().toString().substring(0, 8);
		Authorisation aerb = service.create("AERB", form("A-" + no), null, user);
		Authorisation srf = service.create("SRF", form("S-" + no), null, user);

		assertThat(service.list("AERB", 1).items()).extracting(Authorisation::id).contains(aerb.id()).doesNotContain(srf.id());
		assertThat(service.list("SRF", 1).items()).extracting(Authorisation::id).contains(srf.id()).doesNotContain(aerb.id());

		assertThatThrownBy(() -> service.get("AERB", srf.id())).isInstanceOf(ComplianceException.class);
		assertThatThrownBy(() -> service.update("AERB", srf.id(), form("X-" + no), null, user))
			.isInstanceOf(ComplianceException.class);
		assertThatThrownBy(() -> service.delete("SRF", aerb.id(), user)).isInstanceOf(ComplianceException.class);

		service.delete("SRF", srf.id(), user);
		service.delete("AERB", aerb.id(), user);
		assertThat(service.list("SRF", 1).items()).extracting(Authorisation::id).doesNotContain(srf.id());
	}
}
