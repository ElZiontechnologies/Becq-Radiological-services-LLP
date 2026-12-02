package com.becq.qamanager.crm.common;

import java.util.Map;

/**
 * A list's ORDER BY from the sort the page asks for: "name" ascending, "-name" descending. Only the keys a list
 * names are allowed, and they map to SQL written here, so nothing the browser sends reaches the SQL.
 */
public final class SortKey {

	private SortKey() {
	}

	/** @param columns key → SQL expression; @param fallback the list's usual order, also the tie-break */
	public static String orderBy(String raw, Map<String, String> columns, String fallback, String tieBreak) {
		if (raw == null || raw.isBlank()) {
			return fallback;
		}
		boolean descending = raw.startsWith("-");
		String column = columns.get(descending ? raw.substring(1) : raw);
		if (column == null) {
			throw ApiException.invalid("sort", "This list can't be sorted that way");
		}
		return column + (descending ? " DESC" : " ASC") + " NULLS LAST, " + tieBreak;
	}
}
