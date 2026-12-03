package com.becq.qamanager.crm.common;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** The {"items", "total"} answer of a list. The query selects count(*) OVER () AS total. */
public final class ListResult {

	private ListResult() {
	}

	public static Map<String, Object> of(List<Map<String, Object>> items) {
		Object total = items.isEmpty() ? 0 : items.getFirst().get("total");
		items.forEach(row -> row.remove("total"));
		Map<String, Object> result = new LinkedHashMap<>();
		result.put("items", items);
		result.put("total", total);
		return result;
	}
}
