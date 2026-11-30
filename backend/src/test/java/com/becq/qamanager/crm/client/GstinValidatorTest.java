package com.becq.qamanager.crm.client;

import static org.assertj.core.api.Assertions.assertThat;

import com.becq.qamanager.crm.client.IndianStates.State;

import org.junit.jupiter.api.Test;

class GstinValidatorTest {

	private static final State TAMIL_NADU = new State("33", "Tamil Nadu");
	private static final State MAHARASHTRA = new State("27", "Maharashtra");

	@Test
	void acceptsValidNumbers() {
		assertThat(GstinValidator.validate("27AAPFU0939F1ZV", MAHARASHTRA)).isEmpty();
		assertThat(GstinValidator.validate("33AABCK1234F1Z6", TAMIL_NADU)).isEmpty();
		assertThat(GstinValidator.validate(" 33aabck1234f1z6 ", TAMIL_NADU)).isEmpty();
	}

	@Test
	void blankIsAllowed() {
		assertThat(GstinValidator.validate(null, TAMIL_NADU)).isEmpty();
		assertThat(GstinValidator.validate("  ", TAMIL_NADU)).isEmpty();
	}

	@Test
	void refusesBadFormatFirst() {
		assertThat(GstinValidator.validate("32ABC", TAMIL_NADU).orElseThrow()).contains("15 characters");
	}

	@Test
	void refusesOtherStateAndNamesIt() {
		// The check digit is wrong too: the state message must come first.
		assertThat(GstinValidator.validate("32AABCK1234F1Z6", TAMIL_NADU).orElseThrow()).contains("Kerala", "Tamil Nadu");
	}

	@Test
	void refusesWrongCheckDigit() {
		assertThat(GstinValidator.validate("33AABCK1234F1Z5", TAMIL_NADU).orElseThrow()).contains("last character");
	}
}
