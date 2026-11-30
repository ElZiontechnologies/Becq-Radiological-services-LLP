package com.becq.qamanager.auth;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class PasswordPolicyTest {

	@Test
	void acceptsLongVariedPassword() {
		assertThat(PasswordPolicy.validate("river-lamp-copper-71", "ravi")).isEmpty();
	}

	@Test
	void rejectsShortPassword() {
		assertThat(PasswordPolicy.validate("Short1!", "ravi")).isPresent();
	}

	@Test
	void rejectsPasswordContainingUsername() {
		assertThat(PasswordPolicy.validate("my-Ravi-password-2026", "ravi")).isPresent();
	}

	@Test
	void rejectsRepetitivePassword() {
		assertThat(PasswordPolicy.validate("aaaaaaaaaaaaaaaa", "ravi")).isPresent();
	}
}
