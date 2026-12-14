package com.becq.qamanager.messaging;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.Map;

import org.junit.jupiter.api.Test;

class ReminderTextTest {

	private static final LocalDate TODAY = LocalDate.of(2026, 12, 12);

	private static ReminderText.Row row(String contact, LocalDate due) {
		return new ReminderText.Row(7, "City Hospital", contact, "98430 12345", "qa@city.in", "C_ARM", "SN-1", "ULR123",
				"BRS/26/0001", due);
	}

	@Test
	void fillsEveryPlaceholder() {
		Map<String, String> v = ReminderText.values(row("Dr Rao", LocalDate.of(2027, 1, 12)), TODAY);
		String text = ReminderText.fill("Dear {contact}, your {machine} (S/N {serial}) {dueText}; {daysLeft} days. {ulr} {requestNo} {institute}", v);
		assertThat(text).isEqualTo("Dear Dr Rao, your C-Arm (S/N SN-1) is due on 12 Jan 2027; 31 days. ULR123 BRS/26/0001 City Hospital");
	}

	@Test
	void overdueSaysWasDueAndNoContactFallsBackToTheInstitute() {
		Map<String, String> v = ReminderText.values(row("", LocalDate.of(2026, 12, 1)), TODAY);
		assertThat(ReminderText.fill("Dear {contact}, it {dueText}.", v)).isEqualTo("Dear City Hospital, it was due on 1 Dec 2026.");
	}

	@Test
	void unknownPlaceholdersStayVisibleAndDollarSignsAreSafe() {
		assertThat(ReminderText.fill("{nope} costs $5", Map.of())).isEqualTo("{nope} costs $5");
	}

	@Test
	void mobileNumbersAndEmails() {
		assertThat(ReminderService.mobile("98430 12345")).isEqualTo("919843012345");
		assertThat(ReminderService.mobile("098430-12345")).isEqualTo("919843012345");
		assertThat(ReminderService.mobile("044 2345")).isNull();
		assertThat(ReminderService.email(" qa@city.in ")).isEqualTo("qa@city.in");
		assertThat(ReminderService.email("not an email")).isNull();
	}
}
