package com.becq.qamanager.compliance.common;

import java.time.LocalDate;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class DueDatesTest {

	@Test
	void qaDueMatchesBecqReport() {
		// FIXED.xlsx: QA done 2026-09-25, next due 2028-09-24
		assertThat(DueDates.next(LocalDate.of(2026, 9, 25), 24)).isEqualTo(LocalDate.of(2028, 9, 24));
	}

	@Test
	void calibrationValidityMatchesBecqReport() {
		// Piranha 657: calibrated 21.06.2025, valid until 20.06.2027
		assertThat(DueDates.next(LocalDate.of(2025, 6, 21), 24)).isEqualTo(LocalDate.of(2027, 6, 20));
	}

	@Test
	void leapDay() {
		assertThat(DueDates.next(LocalDate.of(2028, 2, 29), 24)).isEqualTo(LocalDate.of(2030, 2, 27));
	}

	@Test
	void rejectsZeroMonths() {
		assertThatThrownBy(() -> DueDates.next(LocalDate.of(2026, 1, 1), 0)).isInstanceOf(IllegalArgumentException.class);
	}
}
