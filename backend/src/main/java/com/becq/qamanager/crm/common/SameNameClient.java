package com.becq.qamanager.crm.common;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.simple.JdbcClient;

/**
 * An import row whose client name several clients share. The row's result lists them under {@code clients}, and the user
 * says which one it is: the row is sent again with that client's id as {@code _client}. It is never guessed.
 */
public final class SameNameClient {

	/** The row key the page sets to the id of the chosen client. */
	public static final String KEY = "_client";

	private SameNameClient() {
	}

	/**
	 * @param ids  the active clients the row could mean, at least two
	 * @param row  the row, with the user's choice in it if one was made
	 * @return the chosen client; a choice that is not one of them counts as none
	 */
	public static long chosen(JdbcClient jdbc, List<Long> ids, String name, Map<String, String> row, Map<String, Object> result) {
		result.put("clients", jdbc.sql("""
				SELECT id, client_code, city, state, phone FROM client WHERE id IN (:ids) ORDER BY id""")
			.param("ids", ids)
			.query((rs, n) -> {
				Map<String, Object> client = new LinkedHashMap<>();
				client.put("id", rs.getLong("id"));
				client.put("code", rs.getString("client_code"));
				client.put("city", rs.getString("city"));
				client.put("state", rs.getString("state"));
				client.put("phone", rs.getString("phone"));
				return client;
			})
			.list());
		String choice = row.get(KEY);
		return ids.stream()
			.filter(id -> id.toString().equals(choice))
			.findFirst()
			.orElseThrow(() -> new IllegalArgumentException("More than one client is called \"" + name + "\". Choose which one"));
	}
}
