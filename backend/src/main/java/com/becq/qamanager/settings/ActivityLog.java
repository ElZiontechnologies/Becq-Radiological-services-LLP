package com.becq.qamanager.settings;

import com.becq.qamanager.auth.SessionUser;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Records who changed what through Settings and Staff Management, for the audit log. */
@Component
public class ActivityLog {

	private static final int MAX_ACTION = 300;

	private final JdbcClient jdbc;

	public ActivityLog(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	public void record(SessionUser user, String action) {
		String text = action.length() > MAX_ACTION ? action.substring(0, MAX_ACTION - 1) + "…" : action;
		jdbc.sql("INSERT INTO activity_log (user_id, user_name, action) VALUES (:id, :name, :action)")
			.param("id", user.id())
			.param("name", user.name())
			.param("action", text)
			.update();
	}
}
