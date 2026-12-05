package com.becq.qamanager.admin;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.OffsetDateTime;
import java.util.List;

import com.becq.qamanager.auth.SessionUser;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Records and searches administrative activity alongside authentication events.
 */
@Service
public class ActivityLogService {

	private static final int MAX_ENTRIES = 400;

	public record AuditEntry(OffsetDateTime ts, String user, String action) {
		static AuditEntry map(ResultSet rs, int rowNum) throws SQLException {
			return new AuditEntry(
					rs.getObject("ts", OffsetDateTime.class),
					rs.getString("actor"),
					rs.getString("action"));
		}
	}

	private final JdbcClient jdbc;

	public ActivityLogService(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	public void record(SessionUser actor, String action) {
		Long userId = actor != null ? actor.id() : null;
		String actorName = actor != null ? actor.name() : "System";
		jdbc.sql("""
				INSERT INTO activity_log (user_id, actor_name, action)
				VALUES (:userId, :actorName, :action)""")
				.param("userId", userId, Types.BIGINT)
				.param("actorName", actorName, Types.VARCHAR)
				.param("action", action, Types.VARCHAR)
				.update();
	}

	public List<AuditEntry> search(String query) {
		String term = query == null ? "" : query.trim();
		String pattern = term.isEmpty() ? "" : "%" + term + "%";
		return jdbc
				.sql("""
						SELECT ts, actor, action FROM (
						    SELECT created_at AS ts, actor_name AS actor, action FROM activity_log
						    UNION ALL
						    SELECT a.created_at AS ts,
						           COALESCE(u.full_name, a.username, 'Unknown') AS actor,
						           CASE a.event
						               WHEN 'LOGIN_SUCCESS' THEN 'Signed in'
						               WHEN 'LOGOUT' THEN 'Signed out'
						               WHEN 'LOGIN_FAILED' THEN 'Failed sign-in attempt (' || COALESCE(a.username, '') || ')'
						               WHEN 'LOGIN_LOCKED' THEN 'Account locked after failed attempts (' || COALESCE(a.username, '') || ')'
						               WHEN 'LOGIN_THROTTLED' THEN 'Sign-in throttled from IP ' || COALESCE(a.ip_address, '')
						               WHEN 'SETUP_ADMIN' THEN 'Created administrator account'
						               ELSE a.event
						           END AS action
						    FROM auth_audit a
						    LEFT JOIN app_user u ON u.id = a.user_id
						) combined
						WHERE (:pattern = '' OR actor ILIKE :pattern OR action ILIKE :pattern)
						ORDER BY ts DESC
						LIMIT :limit""")
				.param("pattern", pattern)
				.param("limit", MAX_ENTRIES)
				.query(AuditEntry::map)
				.list();
	}
}
