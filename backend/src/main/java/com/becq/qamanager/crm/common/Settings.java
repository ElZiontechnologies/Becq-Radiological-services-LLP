package com.becq.qamanager.crm.common;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Read-only view of app_setting. The Settings module owns editing it. */
@Component
public class Settings {

	private final JdbcClient jdbc;

	public Settings(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	public int dueSoonDays() {
		return number("due_soon_days", 60);
	}

	public int qaFrequencyMonths() {
		return number("qa_frequency_months", 24);
	}

	private int number(String key, int fallback) {
		return jdbc.sql("SELECT value FROM app_setting WHERE key = :key")
			.param("key", key)
			.query(String.class)
			.optional()
			.map(Integer::valueOf)
			.orElse(fallback);
	}
}
