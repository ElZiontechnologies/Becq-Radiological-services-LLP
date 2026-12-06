package com.becq.qamanager.compliance.aerb;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.UUID;

import com.becq.qamanager.auth.SessionUser;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;

import static org.assertj.core.api.Assertions.assertThat;

/** A certificate holds an AERB file and an SRF file; each can be added, replaced and removed on its own. */
@SpringBootTest
@ActiveProfiles("test")
class AuthorisationFilesTest {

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

	private static MockMultipartFile pdf(String name) {
		return new MockMultipartFile("file", name, "application/pdf",
				("%PDF-1.7 " + name).getBytes(StandardCharsets.US_ASCII));
	}

	private long stored(Long id) {
		return jdbc.sql("SELECT count(*) FROM stored_file WHERE id = :id").param("id", id).query(Long.class).single();
	}

	@Test
	void eachFileIsKeptReplacedAndRemovedOnItsOwn() {
		SessionUser user = admin();
		String no = UUID.randomUUID().toString().substring(0, 12);
		AuthorisationForm form = new AuthorisationForm("C_ARM", no, LocalDate.of(2025, 1, 1), LocalDate.of(2099, 12, 31), null);

		Authorisation made = service.create(form, pdf("aerb.pdf"), pdf("srf.pdf"), user);
		assertThat(made.fileName()).isEqualTo("aerb.pdf");
		assertThat(made.srfFileName()).isEqualTo("srf.pdf");

		Authorisation replaced = service.attachFile(made.id(), AuthorisationService.Slot.SRF, pdf("srf2.pdf"), user);
		assertThat(replaced.srfFileName()).isEqualTo("srf2.pdf");
		assertThat(replaced.fileId()).isEqualTo(made.fileId());
		assertThat(stored(made.srfFileId())).isZero();

		Authorisation without = service.removeFile(made.id(), AuthorisationService.Slot.SRF, user);
		assertThat(without.srfFileId()).isNull();
		assertThat(without.fileName()).isEqualTo("aerb.pdf");

		Authorisation edited = service.update(made.id(), form, null, pdf("srf3.pdf"), user);
		assertThat(edited.fileId()).isEqualTo(made.fileId());
		assertThat(edited.srfFileName()).isEqualTo("srf3.pdf");

		service.delete(made.id(), user);
		assertThat(stored(made.fileId())).isZero();
		assertThat(stored(edited.srfFileId())).isZero();
	}

	@Test
	void searchFindsACertificateByNumberTypeOrRemarks() {
		SessionUser user = admin();
		String no = "S" + UUID.randomUUID().toString().substring(0, 10);
		service.create(new AuthorisationForm("C_ARM", no, LocalDate.of(2025, 1, 1), LocalDate.of(2099, 12, 31), "needle remark"), null, null, user);

		assertThat(service.list(1, no.toLowerCase()).items()).extracting(Authorisation::certificateNo).containsExactly(no);
		assertThat(service.list(1, "needle remark").items()).extracting(Authorisation::certificateNo).contains(no);
		assertThat(service.list(1, "c-arm").items()).isEmpty();
		assertThat(service.list(1, "c arm").items()).extracting(Authorisation::certificateNo).contains(no);
		assertThat(service.list(1, "%").items()).isEmpty();
		assertThat(service.list(1, " ").total()).isGreaterThanOrEqualTo(1);
		assertThat(service.list(1, null).total()).isGreaterThanOrEqualTo(1);
	}
}
