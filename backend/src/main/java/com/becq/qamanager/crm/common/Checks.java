package com.becq.qamanager.crm.common;

import java.util.Collection;
import java.util.Locale;

/** Small input checks shared by the CRM forms. */
public final class Checks {

	private Checks() {
	}

	/** Trims, drops control characters and returns null for blank. Line breaks are kept for addresses and notes. */
	public static String text(String value, int max, String field, String label) {
		if (value == null) {
			return null;
		}
		String clean = value.replace("\r\n", "\n").replaceAll("[\\p{Cntrl}&&[^\n\t]]", "").strip();
		if (clean.isEmpty()) {
			return null;
		}
		if (clean.length() > max) {
			throw ApiException.invalid(field, label + " can have at most " + max + " characters");
		}
		return clean;
	}

	public static String required(String value, int max, String field, String label) {
		String clean = text(value, max, field, label);
		if (clean == null) {
			throw ApiException.invalid(field, label + " is required");
		}
		return clean;
	}

	public static String reason(String value, int min, int max) {
		String clean = required(value, max, "reason", "Reason");
		if (clean.length() < min) {
			throw ApiException.invalid("reason", "Write a reason of at least " + min + " characters");
		}
		return clean;
	}

	public static String oneOf(Collection<String> allowed, String value, String field, String label) {
		String clean = required(value, 40, field, label);
		if (!allowed.contains(clean)) {
			throw ApiException.invalid(field, "Choose a valid " + label.toLowerCase(Locale.ROOT));
		}
		return clean;
	}

	public static String collapseSpaces(String value) {
		return value == null ? null : value.strip().replaceAll("\\s+", " ");
	}

	public static String normName(String value) {
		return collapseSpaces(value).toLowerCase(Locale.ROOT);
	}

	/** "cf 20391", "CF-20391" and "CF/20391" are the same machine. */
	public static String normSerial(String value) {
		return value.toUpperCase(Locale.ROOT).replaceAll("[\\s\\-/]", "");
	}

	/** Pattern for LIKE that treats the user's % and _ as plain characters; null when there is nothing to search. */
	public static String like(String value) {
		if (value == null || value.isBlank()) {
			return null;
		}
		String escaped = collapseSpaces(value).toLowerCase(Locale.ROOT)
			.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
		return "%" + escaped + "%";
	}

	public static String blankToNull(String value) {
		return value == null || value.isBlank() ? null : value.strip();
	}
}
