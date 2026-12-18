package com.becq.qamanager.crm.common;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

/** An import row without the values that keep it from being saved, for a user who adds it all the same. */
public final class LooseRow {

	private LooseRow() {
	}

	/**
	 * @param optional the fields the row can do without: key → what the page calls it
	 * @param refusal  tries a row without saving it and returns why it is refused, or null
	 * @param notes    gets a line for every value left out
	 * @return the row that can be saved, or null when leaving out optional values does not help
	 */
	public static Map<String, String> of(Map<String, String> fields, Map<String, String> optional,
			Function<Map<String, String>, String> refusal, List<String> notes) {
		Map<String, String> row = new LinkedHashMap<>(fields);
		String error = refusal.apply(row);
		if (error == null) {
			return row;
		}
		Map<String, String> bare = new LinkedHashMap<>(fields);
		bare.keySet().removeAll(optional.keySet());
		if (refusal.apply(bare) != null) {
			return null; // what it can't do without is wrong
		}
		while (error != null) {
			String culprit = null;
			String next = null;
			for (String key : optional.keySet()) {
				if (!row.containsKey(key)) {
					continue;
				}
				Map<String, String> without = new LinkedHashMap<>(row);
				without.remove(key);
				next = refusal.apply(without);
				if (!error.equals(next)) {
					culprit = key;
					break;
				}
			}
			if (culprit == null) {
				return null;
			}
			notes.add(optional.get(culprit) + " \"" + row.remove(culprit) + "\" not filled: " + error);
			error = next;
		}
		return row;
	}
}
