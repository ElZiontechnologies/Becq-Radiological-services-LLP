package com.becq.qamanager.crm.equipment;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;

import org.junit.jupiter.api.Test;

class DueCalculatorTest {

	private static final LocalDate TODAY = LocalDate.of(2026, 11, 29);

	@Test
	void dueDateIsTheDayBeforeTheAnniversary() {
		assertThat(DueCalculator.nextDue(LocalDate.of(2026, 11, 22), 24)).isEqualTo("2028-11-21");
		assertThat(DueCalculator.nextDue(LocalDate.of(2026, 8, 31), 24)).isEqualTo("2028-08-30");
		assertThat(DueCalculator.nextDue(LocalDate.of(2028, 2, 29), 24)).isEqualTo("2030-02-27");
	}

	@Test
	void noQaMeansNoDueDate() {
		assertThat(DueCalculator.nextDue(null, 24)).isNull();
		assertThat(DueCalculator.daysLeft(null, TODAY)).isNull();
		assertThat(DueCalculator.status(null, false, TODAY, 60)).isEqualTo("NO_QA");
	}

	@Test
	void countsDaysOverdueAndDaysLeft() {
		assertThat(DueCalculator.daysLeft(LocalDate.of(2026, 11, 21), TODAY)).isEqualTo(-8);
		assertThat(DueCalculator.daysLeft(LocalDate.of(2027, 1, 15), TODAY)).isEqualTo(47);
		assertThat(DueCalculator.status(LocalDate.of(2027, 1, 15), false, TODAY, 60)).isEqualTo("DUE_SOON");
	}

	@Test
	void statusChangesOnTheBoundaryDays() {
		assertThat(DueCalculator.status(TODAY.minusDays(1), false, TODAY, 60)).isEqualTo("OVERDUE");
		assertThat(DueCalculator.daysLeft(TODAY.minusDays(1), TODAY)).isEqualTo(-1);
		assertThat(DueCalculator.status(TODAY, false, TODAY, 60)).isEqualTo("DUE_SOON");
		assertThat(DueCalculator.status(TODAY.plusDays(60), false, TODAY, 60)).isEqualTo("DUE_SOON");
		assertThat(DueCalculator.status(TODAY.plusDays(61), false, TODAY, 60)).isEqualTo("VALID");
	}

	@Test
	void decommissionedMachinesAreHidden() {
		assertThat(DueCalculator.status(TODAY.minusDays(1), true, TODAY, 60)).isEqualTo("HIDDEN");
	}
}
