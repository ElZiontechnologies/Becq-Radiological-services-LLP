package com.becq.qamanager.compliance.common;

/** Search text turned into an ILIKE pattern that finds the text itself, wildcards in it included. */
public final class Like {

	private Like() {
	}

	public static String containing(String text) {
		// PostgreSQL has no null character, so one typed or pasted in is dropped rather than refused.
		String clean = text == null ? "" : text.replace("\u0000", "").strip();
		return "%" + clean.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
	}

	public static boolean blank(String text) {
		return text == null || text.isBlank();
	}

}
