package com.becq.qamanager.crm.equipment;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;

import org.junit.jupiter.api.Test;

/** Due status and days left are SQL; EquipmentModuleTest checks them on every boundary day. */
class DueCalculatorTest {

	@Test
	void dueDateIsTheDayBeforeTheAnniversary() {
		assertThat(DueCalculator.nextDue(LocalDate.of(2026, 11, 22), 24)).isEqualTo("2028-11-21");
		assertThat(DueCalculator.nextDue(LocalDate.of(2026, 8, 31), 24)).isEqualTo("2028-08-30");
		assertThat(DueCalculator.nextDue(LocalDate.of(2028, 2, 29), 24)).isEqualTo("2030-02-27");
	}

	@Test
	void noQaMeansNoDueDate() {
		assertThat(DueCalculator.nextDue(null, 24)).isNull();
	}
}
