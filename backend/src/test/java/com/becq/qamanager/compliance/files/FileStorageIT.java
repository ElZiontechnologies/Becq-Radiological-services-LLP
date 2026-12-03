package com.becq.qamanager.compliance.files;

import java.nio.charset.StandardCharsets;

import com.becq.qamanager.auth.SessionUser;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockMultipartFile;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Saves and reads a file through the real database (becq_test, never the dev one).
 * Run: ./mvnw test -Dtest=FileStorageIT
 */
@SpringBootTest(properties = "spring.datasource.url=jdbc:postgresql://localhost:5432/becq_test")
class FileStorageIT {

	@Autowired
	FileStorageService files;

	@Autowired
	JdbcClient jdbc;

	@Test
	void storesAndReadsBackTheSameBytes() {
		jdbc.sql("""
				INSERT INTO app_user (username, full_name, role, password_hash)
				VALUES ('file-test', 'File Test', 'ADMIN', 'x') ON CONFLICT (username) DO NOTHING""").update();
		long id = jdbc.sql("SELECT id FROM app_user WHERE username = 'file-test'").query(Long.class).single();
		SessionUser user = new SessionUser(id, "file-test", "File Test", "ADMIN");

		byte[] pdf = "%PDF-1.7 database round trip".getBytes(StandardCharsets.US_ASCII);
		StoredFile saved = files.store(new MockMultipartFile("file", "..\\cert.pdf", "application/pdf", pdf),
				"becq_authorisation", user);

		assertThat(saved.originalName()).isEqualTo("cert.pdf");
		assertThat(saved.contentType()).isEqualTo("application/pdf");
		assertThat(saved.sizeBytes()).isEqualTo(pdf.length);
		assertThat(files.content(saved.id())).hasValueSatisfying(b -> assertThat(b).isEqualTo(pdf));

		assertThatThrownBy(() -> files.store(new MockMultipartFile("file", "x.pdf", "application/pdf", "MZ".getBytes()),
				"becq_authorisation", user)).isInstanceOf(FileRejectedException.class);
	}
}
