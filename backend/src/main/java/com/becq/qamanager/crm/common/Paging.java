package com.becq.qamanager.crm.common;

import java.util.List;
import java.util.Map;
import java.util.function.Function;

/** One page of a list. Without a page number a list is one long page of at most {@code cap} rows. */
public record Paging(int limit, int offset, Integer number) {

	public static final int SIZE = 50;

	public static Paging of(Integer number, int cap) {
		if (number == null) {
			return new Paging(cap, 0, null);
		}
		int page = Math.max(1, Math.min(number, 100_000));
		return new Paging(SIZE, (page - 1) * SIZE, page);
	}

	/**
	 * Runs the query for this page. Past the last page (rows were removed since the list was shown) it asks for the first
	 * row as well, so the total stays right and the page can go back to the last one.
	 */
	public Map<String, Object> run(Function<Paging, List<Map<String, Object>>> query) {
		List<Map<String, Object>> items = query.apply(this);
		Object total = null;
		if (items.isEmpty() && offset > 0) {
			List<Map<String, Object>> first = query.apply(new Paging(1, 0, number));
			total = first.isEmpty() ? 0 : first.getFirst().get("total");
		}
		Map<String, Object> result = ListResult.of(items);
		if (total != null) {
			result.put("total", total);
		}
		if (number != null) {
			result.put("page", number);
			result.put("pageSize", SIZE);
		}
		return result;
	}
}
