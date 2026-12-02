package com.becq.qamanager.crm.common;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Read-only view of app_setting. The Settings module owns editing it. */
@Component
public class Settings {

	private static final Logger LOG = LoggerFactory.getLogger(Settings.class);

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

	/** The address QR codes link to, without a trailing slash; null when it is not set or not an http(s) address. */
	public String publicBaseUrl() {
		String value = value("public_base_url");
		if (value.isEmpty()) {
			return null;
		}
		if (!value.matches("https?://[^\\s/?#]+(/[^\\s?#]*)?")) {
			LOG.warn("app_setting public_base_url = '{}' is not an http(s) address; QR codes use the page address", value);
			return null;
		}
		return value.replaceAll("/+$", "");
	}

	/** A value that is not a positive whole number is logged and replaced by the default, so no page breaks over it. */
	private int number(String key, int fallback) {
		String value = value(key);
		if (value.isEmpty()) {
			return fallback;
		}
		try {
			int number = Integer.parseInt(value);
			if (number > 0) {
				return number;
			}
		}
		catch (NumberFormatException ex) {
			// Logged below.
		}
		LOG.warn("app_setting {} = '{}' is not a positive whole number; using {}", key, value, fallback);
		return fallback;
	}

	/** The setting without surrounding spaces; empty when it is missing. */
	private String value(String key) {
		return jdbc.sql("SELECT value FROM app_setting WHERE key = :key")
			.param("key", key)
			.query(String.class)
			.optional()
			.map(String::strip)
			.orElse("");
	}
}
