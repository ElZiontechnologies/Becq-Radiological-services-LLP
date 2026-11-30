package com.becq.qamanager.auth;

import java.util.Locale;
import java.util.Optional;

/** Rules for new passwords, following NIST SP 800-63B: length matters more than symbols. */
public final class PasswordPolicy {

	public static final int MIN_LENGTH = 12;
	public static final int MAX_LENGTH = 128;
	private static final int MIN_DISTINCT_CHARACTERS = 5;

	private PasswordPolicy() {
	}

	/** Returns the reason the password is rejected, or empty if it is acceptable. */
	public static Optional<String> validate(String password, String username) {
		if (password == null || password.length() < MIN_LENGTH) {
			return Optional.of("Password must be at least " + MIN_LENGTH + " characters");
		}
		if (password.length() > MAX_LENGTH) {
			return Optional.of("Password must be at most " + MAX_LENGTH + " characters");
		}
		if (username != null && !username.isBlank()
				&& password.toLowerCase(Locale.ROOT).contains(username.toLowerCase(Locale.ROOT))) {
			return Optional.of("Password must not contain the username");
		}
		if (password.chars().distinct().count() < MIN_DISTINCT_CHARACTERS) {
			return Optional.of("Password is too repetitive");
		}
		return Optional.empty();
	}
}
