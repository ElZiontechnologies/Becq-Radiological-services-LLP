package com.becq.qamanager.compliance.aerb;

import java.time.LocalDate;

import com.becq.qamanager.compliance.common.ComplianceException;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class AuthorisationValidationTest {

	private static final LocalDate FROM = LocalDate.of(2025, 1, 1);
	private static final LocalDate UNTIL = LocalDate.of(2029, 12, 31);

	@Test
	void acceptsAndTrims() {
		AuthorisationService.Clean c = AuthorisationService.validate(
				new AuthorisationForm("C_ARM", " AERB/QA/123 ", FROM, UNTIL, " "));
		assertThat(c.type()).isEqualTo("C_ARM");
		assertThat(c.no()).isEqualTo("AERB/QA/123");
		assertThat(c.remarks()).isNull();
	}

	@Test
	void rejectsMissingFieldsWithFieldName() {
		assertField(new AuthorisationForm("C_ARM", null, FROM, UNTIL, null), "certificateNo");
		assertField(new AuthorisationForm("C_ARM", "X", null, UNTIL, null), "validFrom");
		assertField(new AuthorisationForm("C_ARM", "X", FROM, null, null), "validUntil");
	}

	@Test
	void typeMustBeOneOfTheList() {
		assertField(new AuthorisationForm(null, "X", FROM, UNTIL, null), "authorisationType");
		assertField(new AuthorisationForm("QA Service Agency", "X", FROM, UNTIL, null), "authorisationType");
	}

	@Test
	void certificateNumberIsAtMost20Characters() {
		AuthorisationService.validate(new AuthorisationForm("C_ARM", "1".repeat(20), FROM, UNTIL, null));
		assertField(new AuthorisationForm("C_ARM", "1".repeat(21), FROM, UNTIL, null), "certificateNo");
	}

	@Test
	void rejectsUntilBeforeFrom() {
		assertField(new AuthorisationForm("C_ARM", "X", UNTIL, FROM, null), "validUntil");
	}

	private static void assertField(AuthorisationForm form, String field) {
		assertThatThrownBy(() -> AuthorisationService.validate(form))
			.isInstanceOfSatisfying(ComplianceException.class, ex -> assertThat(ex.field()).isEqualTo(field));
	}
}
