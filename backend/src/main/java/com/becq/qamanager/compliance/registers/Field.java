package com.becq.qamanager.compliance.registers;

import java.util.List;

/** One form field of a register, mapped to one column. Column names come from code, never from the request. */
public record Field(String name, String column, Kind kind, boolean required, int max, List<String> options) {

	public enum Kind { TEXT, DATE, DECIMAL, ID, CHOICE, CHOICES }

	public static final List<String> MODALITIES = List.of("FIXED_RADIOGRAPHY", "MOBILE_PORTABLE_RADIOGRAPHY", "C_ARM",
			"CATH_LAB", "MAMMOGRAPHY", "IOPA", "OPG", "CBCT", "BMD");

	public static Field text(String name, String column, boolean required, int max) {
		return new Field(name, column, Kind.TEXT, required, max, List.of());
	}

	public static Field date(String name, String column, boolean required) {
		return new Field(name, column, Kind.DATE, required, 0, List.of());
	}

	public static Field decimal(String name, String column, boolean required) {
		return new Field(name, column, Kind.DECIMAL, required, 0, List.of());
	}

	public static Field id(String name, String column, boolean required) {
		return new Field(name, column, Kind.ID, required, 0, List.of());
	}

	public static Field choice(String name, String column, boolean required, List<String> options) {
		return new Field(name, column, Kind.CHOICE, required, 0, options);
	}

	/** Several options stored comma-separated. */
	public static Field choices(String name, String column, boolean required, List<String> options) {
		return new Field(name, column, Kind.CHOICES, required, 0, options);
	}
}
