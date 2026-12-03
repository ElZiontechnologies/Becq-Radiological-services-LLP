package com.becq.qamanager.compliance.instruments;

import java.time.LocalDate;
import java.util.UUID;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.compliance.common.ComplianceException;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.CalibrationForm;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.CheckForm;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.Detail;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.InstrumentForm;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;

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
	void expiredInstrumentIsBlockedAndHistoryStillCounts() {
		jdbc.sql("""
				INSERT INTO app_user (username, full_name, role, password_hash)
				VALUES ('instrument-test', 'Instrument Test', 'ADMIN', 'x') ON CONFLICT (username) DO NOTHING""").update();
		long uid = jdbc.sql("SELECT id FROM app_user WHERE username = 'instrument-test'").query(Long.class).single();
		SessionUser user = new SessionUser(uid, "instrument-test", "Instrument Test", "ADMIN");

		long id = service.create(new InstrumentForm("Meter", "Multifunction meter", "RTI", null,
				UUID.randomUUID().toString(), null, null), user).id();
		LocalDate inside = LocalDate.of(2023, 5, 1);
		assertThat(service.isUsable(id, inside)).isFalse();

		Detail d = service.addCalibration(id,
				new CalibrationForm("Lab", "C-1", LocalDate.of(2023, 1, 1), null), null, user);
		assertThat(d.calibrations().getFirst().validUntil()).isEqualTo(LocalDate.of(2024, 12, 31));
		assertThat(service.isUsable(id, inside)).isTrue();
		assertThatThrownBy(() -> service.requireUsable(id, LocalDate.of(2025, 1, 1)))
			.isInstanceOf(ComplianceException.class).hasMessageContaining("no valid calibration");

		assertThat(service.addCheck(id, new CheckForm(inside, "Johny", "PASS", null), null, user).checks()).hasSize(1);
		assertThat(service.detail(id).usage()).isEmpty();

		service.removeCalibration(id, d.calibrations().getFirst().id(), user);
		assertThat(service.isUsable(id, inside)).isFalse();
	}
}
