package com.becq.qamanager.compliance.nabl;

import java.util.regex.Pattern;

/**
 * BECQ's ULR, 26 characters, as printed on its reports:
 * {@code NABLT0926TN19488} (16) + {@code YY} (2) + location {@code 0} lab / {@code 1} site (1) + running number (7).
 * Example: {@code NABLT0926TN194882600000002}.
 */
public final class UlrFormat {

	public static final int LENGTH = 26;
	public static final int PREFIX_LENGTH = 16;
	public static final int MAX_SEQ = 9_999_999;
	private static final Pattern PREFIX = Pattern.compile("^[A-Z0-9]{16}$");

	private UlrFormat() {
	}

	public static String format(String prefix, int year, char location, int seq) {
		if (prefix == null || !PREFIX.matcher(prefix).matches()) {
			throw new IllegalArgumentException("ULR prefix must be 16 capital letters or digits");
		}
		if (year < 2000 || year > 2099) {
			throw new IllegalArgumentException("Year out of range: " + year);
		}
		if (location != '0' && location != '1') {
			throw new IllegalArgumentException("Location must be 0 (lab) or 1 (site)");
		}
		if (seq < 1 || seq > MAX_SEQ) {
			throw new IllegalArgumentException("Running number out of range: " + seq);
		}
		return prefix + String.format("%02d", year % 100) + location + String.format("%07d", seq);
	}

	public static boolean isValid(String prefix, String ulr) {
		return ulr != null && ulr.length() == LENGTH && ulr.startsWith(prefix)
				&& ulr.substring(PREFIX_LENGTH).matches("^[0-9]{2}[01][0-9]{7}$") && !ulr.endsWith("0000000");
	}
}
