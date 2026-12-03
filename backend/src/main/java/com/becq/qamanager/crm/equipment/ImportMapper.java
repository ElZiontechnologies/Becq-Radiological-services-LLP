package com.becq.qamanager.crm.equipment;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeFormatterBuilder;
import java.time.format.DateTimeParseException;
import java.time.format.ResolverStyle;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Stream;

/** Understands the many ways old Excel sheets spell headers, modalities and dates. No Spring, no database. */
public final class ImportMapper {

	private static final Map<String, String> FIELD_BY_HEADER = new HashMap<>();

	static {
		alias("client", "client", "clientcode", "clientname", "hospital");
		// Not "type": in client sheets that is the kind of client.
		alias("modality", "modality", "equipment", "equipmenttype", "machine", "machinetype");
		// Not "slno" or "srno": those number the rows of a sheet.
		alias("serial", "serial", "serialno", "serialnumber", "machineserial", "machineserialno", "equipmentserial",
				"equipmentserialno");
		alias("licence", "licence", "licenceno", "licenseno", "regno", "registrationno");
		alias("lastQa", "lastqa", "lastqadate", "qadate", "dateofqa");
		alias("make", "make");
		alias("model", "model");
		alias("aerbStatus", "aerbstatus");
		alias("tube", "tube", "tubeserial", "tubeserialno");
		alias("kvp", "kvp", "maxkvp");
		alias("ma", "ma", "maxma");
		alias("room", "room");
		alias("installationDate", "installationdate");
		alias("frequency", "frequency", "qafrequency", "frequencymonths", "qafrequencymonths");
		alias("status", "status");
	}

	/** Checked top to bottom: "Mobile DR" must be found as mobile before "dr" makes it fixed. */
	private static final Map<String, List<String>> MODALITY_WORDS = new LinkedHashMap<>();

	static {
		MODALITY_WORDS.put("CATH_LAB", List.of("cathlab", "cath"));
		MODALITY_WORDS.put("C_ARM", List.of("carm"));
		MODALITY_WORDS.put("MAMMOGRAPHY", List.of("mammo"));
		MODALITY_WORDS.put("CBCT", List.of("cbct", "conebeam"));
		MODALITY_WORDS.put("OPG", List.of("opg", "panoramic"));
		MODALITY_WORDS.put("IOPA", List.of("iopa", "intraoral", "dentalxray"));
		MODALITY_WORDS.put("BMD", List.of("bmd", "dexa", "bonedensit"));
		MODALITY_WORDS.put("MOBILE_PORTABLE_RADIOGRAPHY", List.of("mobile", "portable"));
		MODALITY_WORDS.put("FIXED_RADIOGRAPHY", List.of("fixed", "radiograph", "xray"));
	}

	private static final List<DateTimeFormatter> DATES = List.of(format("uuuu-MM-dd"), format("d/M/uuuu"),
			format("d-M-uuuu"), format("d.M.uuuu"), format("d MMM uuuu"), format("d-MMM-uuuu"), format("d/M/uu"),
			format("d-MMM-uu"), format("d-M-uu"), format("uuuu/M/d"), format("d MMMM uuuu"), format("d-MMMM-uuuu"));

	private ImportMapper() {
	}

	private static void alias(String field, String... headers) {
		for (String header : headers) {
			FIELD_BY_HEADER.put(header, field);
		}
	}

	private static DateTimeFormatter format(String pattern) {
		return new DateTimeFormatterBuilder().parseCaseInsensitive()
			.appendPattern(pattern)
			.toFormatter(Locale.ENGLISH)
			.withResolverStyle(ResolverStyle.STRICT);
	}

	/** Renames a pasted row's headers to our field names. Unknown headers and blank cells are dropped. */
	public static Map<String, String> fields(Map<String, String> row) {
		Map<String, String> result = new LinkedHashMap<>();
		row.forEach((header, value) -> {
			String field = header == null ? null
					: FIELD_BY_HEADER.get(header.toLowerCase(Locale.ROOT).replaceAll("[\\s._-]", ""));
			if (field != null && value != null && !value.isBlank()) {
				result.putIfAbsent(field, value.strip());
			}
		});
		return result;
	}

	public static String modality(String cell) {
		String text = Objects.requireNonNullElse(cell, "");
		String letters = text.toLowerCase(Locale.ROOT).replaceAll("[^a-z]", "");
		if (letters.isEmpty()) {
			throw new IllegalArgumentException("Modality is missing");
		}
		for (Map.Entry<String, List<String>> entry : MODALITY_WORDS.entrySet()) {
			if (entry.getValue().stream().anyMatch(letters::contains)) {
				return entry.getKey();
			}
		}
		// Two-letter words are matched whole, so "chromatography" does not count as CR.
		if (text.toLowerCase(Locale.ROOT).matches("(?s).*\\b(dr|cr)\\b.*")) {
			return "FIXED_RADIOGRAPHY";
		}
		throw new IllegalArgumentException("\"" + text.strip() + "\" is not one of the 9 modalities");
	}

	public static LocalDate date(String text, String label) {
		if (text == null || text.isBlank()) {
			return null;
		}
		String value = text.strip().replaceAll("\\s+", " ");
		for (DateTimeFormatter format : DATES) {
			try {
				return LocalDate.parse(value, format);
			}
			catch (DateTimeParseException ex) {
				// try the next spelling
			}
		}
		throw new IllegalArgumentException(label + " \"" + value + "\" is not a date we understand. Use 22/11/2026");
	}

	public static String serial(Map<String, String> fields) {
		String serial = fields.get("serial");
		if (serial == null) {
			throw new IllegalArgumentException("Serial number is missing");
		}
		return serial;
	}

	public static String aerbStatus(String text, boolean hasLicence) {
		if (text == null) {
			return hasLicence ? "LICENCE" : "NOT_YET_APPLIED";
		}
		String letters = text.toLowerCase(Locale.ROOT).replaceAll("[^a-z]", "");
		if (letters.startsWith("not") || Set.of("", "na", "nil").contains(letters)) {
			return "NOT_YET_APPLIED";
		}
		// Before licence and registration, so that "applied for licence" is not read as licensed.
		if (letters.contains("appl")) {
			return "APPLIED";
		}
		if (letters.contains("regist")) {
			return "REGISTRATION";
		}
		if (letters.contains("licen")) {
			return "LICENCE";
		}
		throw new IllegalArgumentException("AERB status \"" + text + "\" is not known");
	}

	public static String status(String text) {
		if (text == null) {
			return "IN_SERVICE";
		}
		String letters = text.toLowerCase(Locale.ROOT).replaceAll("[^a-z]", "");
		// First, so that "not working" is not read as working.
		if (Stream.of("not", "out", "break", "repair", "down").anyMatch(letters::contains)) {
			return "UNDER_REPAIR";
		}
		if (letters.contains("service") || letters.contains("working") || letters.equals("active")) {
			return "IN_SERVICE";
		}
		throw new IllegalArgumentException("Status \"" + text + "\" can't be imported. Use In service or Under repair, "
				+ "and decommission the machine after the import");
	}
}
