package com.becq.qamanager.crm.common;

import java.time.LocalDate;
import java.util.Collection;
import java.util.Locale;
import java.util.regex.Pattern;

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

	private static final Pattern NAME_CHARS = Pattern.compile("[\\p{L}\\p{M}\\p{N} .,&'’()/-]*");

	private static final Pattern ADDRESS_CHARS = Pattern.compile("[\\p{L}\\p{M}\\p{N} .,&'’()/#:;\\n-]*");

	/**
	 * A name of a client or a place holds letters (any script, so Tamil too), numbers, spaces and . , &amp; ' ( ) / -.
	 * Anything else, such as "++__**", is a typing mistake. Null stays null.
	 */
	public static String nameChars(String value, String field, String label) {
		if (value != null && !NAME_CHARS.matcher(value).matches()) {
			throw ApiException.invalid(field, label + " can have letters, numbers, spaces and . , & ' ( ) / - only");
		}
		return value;
	}

	/** An address holds what a name holds, and also # : ; and line breaks. */
	public static String addressChars(String value, String field, String label) {
		if (value != null && !ADDRESS_CHARS.matcher(value).matches()) {
			throw ApiException.invalid(field, label + " can have letters, numbers, spaces and . , & ' ( ) / # : ; - only");
		}
		return value;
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
		String escaped = collapseSpaces(value.replaceAll("\\p{Cntrl}", " ")).toLowerCase(Locale.ROOT)
			.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
		return "%" + escaped + "%";
	}

	public static String blankToNull(String value) {
		String clean = value == null ? "" : value.replaceAll("\\p{Cntrl}", "").strip();
		return clean.isEmpty() ? null : clean;
	}

	/** Refuses dates that can only be typing mistakes, such as the year 0026. */
	public static LocalDate date(LocalDate value, String field, String label) {
		if (value != null && (value.getYear() < 1950 || value.getYear() > 2100)) {
			throw ApiException.invalid(field, label + " must have a year between 1950 and 2100");
		}
		return value;
	}

	/** The two ends of a date filter, either of which may be empty. */
	public static void range(LocalDate from, LocalDate to) {
		date(from, "from", "From");
		date(to, "to", "To");
		if (from != null && to != null && to.isBefore(from)) {
			throw ApiException.invalid("to", "The From date is after the To date");
		}
	}

	private static final Pattern EMAIL = Pattern.compile("[^@\\s,;]+@[^@\\s,;]+\\.[^@\\s,;]+");

	/** One email address; null when empty. */
	public static String email(String value, int max, String field, String label) {
		String clean = text(value, max, field, label);
		if (clean != null && !EMAIL.matcher(clean).matches()) {
			throw ApiException.invalid(field, "Enter an email address like name@example.com");
		}
		return clean;
	}

	/** Numbers are written in many ways; a phone number only has to contain enough digits. */
	public static String phone(String value, String field, String label) {
		String clean = text(value, 20, field, label);
		if (clean != null && clean.replaceAll("\\D", "").length() < 6) {
			throw ApiException.invalid(field, label + " must have at least 6 digits");
		}
		return clean;
	}
}
