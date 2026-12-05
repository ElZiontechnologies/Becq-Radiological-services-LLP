package com.becq.qamanager.crm.common;

import java.util.List;
import java.util.Map;
import java.util.function.Function;

import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * One page of a list. Without a page number a list is one long page of at most {@code cap} rows. A page holds
 * {@link #SIZE} rows, or the request's {@code size} parameter (5 to 100), so every paged list takes the same
 * "Rows per page" choice without its own parameter.
 */
public record Paging(int limit, int offset, Integer number) {

	public static final int SIZE = 50;
	private static final int MIN_SIZE = 5;
	private static final int MAX_SIZE = 100;

	public static Paging of(Integer number, int cap) {
		if (number == null) {
			return new Paging(cap, 0, null);
		}
		int size = requestedSize();
		int page = Math.max(1, Math.min(number, 100_000));
		return new Paging(size, (page - 1) * size, page);
	}

	/** The {@code size} of the web request being served; {@link #SIZE} when there is none or it is not a number. */
	private static int requestedSize() {
		RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
		if (!(attributes instanceof ServletRequestAttributes servlet)) {
			return SIZE;
		}
		String raw = servlet.getRequest().getParameter("size");
		if (raw == null || !raw.matches("\\d{1,3}")) {
			return SIZE;
		}
		try {
			int parsed = Integer.parseInt(raw);
			return Math.max(MIN_SIZE, Math.min(parsed, MAX_SIZE));
		}
		catch (NumberFormatException ex) {
			return SIZE;
		}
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
			result.put("pageSize", limit);
		}
		return result;
	}
}
