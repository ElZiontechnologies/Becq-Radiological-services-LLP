package com.becq.qamanager.crm.client;

import java.util.Locale;
import java.util.Optional;
import java.util.regex.Pattern;

/** Three GSTIN checks, each with its own message: format, state, check digit. Blank is allowed. */
public final class GstinValidator {

	private static final Pattern FORMAT = Pattern.compile("^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$");
	private static final String DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

	private GstinValidator() {
	}

	public static String normalise(String gstin) {
		return gstin == null || gstin.isBlank() ? null : gstin.replaceAll("\\s", "").toUpperCase(Locale.ROOT);
	}

	/** Returns the reason the GSTIN is refused, or empty if it is acceptable. */
	public static Optional<String> validate(String gstin, IndianStates.State state) {
		String value = normalise(gstin);
		if (value == null) {
			return Optional.empty();
		}
		if (!FORMAT.matcher(value).matches()) {
			return Optional.of("GSTIN must be 15 characters, like 33AABCK1234F1Z6");
		}
		String code = value.substring(0, 2);
		if (!code.equals(state.code())) {
			String owner = IndianStates.nameOf(code)
				.map(name -> "belongs to " + name)
				.orElse("starts with " + code + ", which is not a state code");
			return Optional.of("This GSTIN " + owner + ", but the client's state is " + state.name());
		}
		if (value.charAt(14) != checkDigit(value)) {
			return Optional.of("The last character of this GSTIN does not match. Check it for a typing mistake");
		}
		return Optional.empty();
	}

	static char checkDigit(String gstin) {
		int sum = 0;
		for (int i = 0; i < 14; i++) {
			int product = DIGITS.indexOf(gstin.charAt(i)) * (i % 2 == 0 ? 1 : 2);
			sum += product / 36 + product % 36;
		}
		return DIGITS.charAt((36 - sum % 36) % 36);
	}
}
