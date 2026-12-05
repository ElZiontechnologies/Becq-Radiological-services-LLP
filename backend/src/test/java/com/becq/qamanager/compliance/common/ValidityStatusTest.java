package com.becq.qamanager.compliance.common;

import java.time.LocalDate;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class ValidityStatusTest {

	private static final LocalDate TODAY = LocalDate.of(2026, 12, 1);

	@Test
	void boundaries() {
		assertThat(ValidityStatus.of(TODAY.plusDays(61), TODAY, 60)).isEqualTo(ValidityStatus.VALID);
		assertThat(ValidityStatus.of(TODAY.plusDays(60), TODAY, 60)).isEqualTo(ValidityStatus.EXPIRING);
		assertThat(ValidityStatus.of(TODAY, TODAY, 60)).isEqualTo(ValidityStatus.EXPIRING);
		assertThat(ValidityStatus.of(TODAY.minusDays(1), TODAY, 60)).isEqualTo(ValidityStatus.EXPIRED);
	}
}
