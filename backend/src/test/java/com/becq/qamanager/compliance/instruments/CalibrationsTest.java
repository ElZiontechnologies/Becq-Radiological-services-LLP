package com.becq.qamanager.compliance.instruments;

import java.time.LocalDate;

import com.becq.qamanager.compliance.common.ComplianceException;
import com.becq.qamanager.compliance.common.ValidityStatus;
import com.becq.qamanager.compliance.instruments.InstrumentRecords.InstrumentForm;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class CalibrationsTest {

	private static final LocalDate TODAY = LocalDate.of(2026, 12, 3);

	@Test
	void validityMatchesBecqReport() {
		assertThat(Calibrations.defaultValidUntil(LocalDate.of(2025, 6, 21))).isEqualTo(LocalDate.of(2027, 6, 20));
	}

	@Test
	void alertsFrom45Days() {
		assertThat(Calibrations.status(TODAY.plusDays(46), TODAY)).isEqualTo(ValidityStatus.VALID);
		assertThat(Calibrations.status(TODAY.plusDays(45), TODAY)).isEqualTo(ValidityStatus.EXPIRING);
		assertThat(Calibrations.status(TODAY.minusDays(1), TODAY)).isEqualTo(ValidityStatus.EXPIRED);
		assertThat(Calibrations.status(null, TODAY)).isEqualTo(ValidityStatus.EXPIRED);
	}

	@Test
	void serialNumberIsRequired() {
		assertThatThrownBy(() -> InstrumentService.validate(new InstrumentForm("a", "b", "c", null, " ", null, null)))
			.isInstanceOfSatisfying(ComplianceException.class, ex -> assertThat(ex.field()).isEqualTo("serialNo"));
	}
}
