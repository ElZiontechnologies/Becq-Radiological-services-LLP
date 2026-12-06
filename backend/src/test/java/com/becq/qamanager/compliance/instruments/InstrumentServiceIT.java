package com.becq.qamanager.compliance.instruments;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.UUID;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.Instrument;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.InstrumentForm;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockMultipartFile;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Runs against becq_test, never the dev database. Run: ./mvnw test -Dtest=InstrumentServiceIT */
@SpringBootTest(properties = "spring.datasource.url=jdbc:postgresql://localhost:5432/becq_test")
class InstrumentServiceIT {

	@Autowired
	InstrumentService service;

	@Autowired
	JdbcClient jdbc;

	@Test
	void savesCertificateAndKeepsItOnEdit() {
		jdbc.sql("""
				INSERT INTO app_user (username, full_name, role, password_hash)
				VALUES ('instrument-test', 'Instrument Test', 'ADMIN', 'x') ON CONFLICT (username) DO NOTHING""").update();
		long uid = jdbc.sql("SELECT id FROM app_user WHERE username = 'instrument-test'").query(Long.class).single();
		SessionUser user = new SessionUser(uid, "instrument-test", "Instrument Test", "ADMIN");

		InstrumentForm form = new InstrumentForm("Meter", "Multifunction meter", "RTI", null,
				UUID.randomUUID().toString(), null, null, LocalDate.of(2024, 1, 1));
		byte[] pdf = "%PDF-1.7 certificate".getBytes(StandardCharsets.US_ASCII);
		Instrument saved = service.create(form, new MockMultipartFile("file", "cert.pdf", "application/pdf", pdf), user);
		assertThat(saved.fileName()).isEqualTo("cert.pdf");
		assertThat(saved.status().name()).isEqualTo("EXPIRED");

		Instrument edited = service.update(saved.id(), form, null, user);
		assertThat(edited.fileId()).isEqualTo(saved.fileId());
		Long first = saved.fileId();
		service.update(saved.id(), form, new MockMultipartFile("file", "v2.pdf", "application/pdf", pdf), user);
		assertThat(jdbc.sql("SELECT count(*) FROM stored_file WHERE id = :id").param("id", first)
			.query(Integer.class).single()).isZero();

		Instrument bare = service.removeFile(saved.id(), user);
		assertThat(bare.fileId()).isNull();
		assertThat(bare.serialNo()).isEqualTo(saved.serialNo());
		Instrument again = service.attachFile(saved.id(), new MockMultipartFile("file", "new.pdf", "application/pdf", pdf), user);
		assertThat(again.fileName()).isEqualTo("new.pdf");

		long removedId = saved.id();
		service.delete(removedId, user);
		assertThatThrownBy(() -> service.delete(removedId, user)).hasMessageContaining("not found");
		assertThatThrownBy(() -> service.get(removedId)).hasMessageContaining("not found");
		assertThat(service.list(9999, null).items()).isNotNull();
		assertThat(jdbc.sql("SELECT count(*) FROM stored_file WHERE id = :id").param("id", again.fileId())
			.query(Integer.class).single()).isZero();
	}
}
