package com.becq.qamanager.settings;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.SessionUser;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** One list of who did what: sign-ins, compliance changes and changes made through Settings and Staff Management. */
@Service
public class AuditLogService {

	public record Entry(OffsetDateTime at, String user, String action) {
	}

	private static final Map<String, String> SIGN_IN = Map.of("LOGIN_SUCCESS", "Signed in", "LOGIN_FAILED",
			"Failed sign-in", "LOGIN_LOCKED", "Account locked after failed sign-ins", "LOGIN_THROTTLED",
			"Sign-in slowed down after repeated failures", "LOGOUT", "Signed out", "ADMIN_CREATED",
			"Created the first administrator");

	private static final String ENTRIES = """
			SELECT a.created_at AS at, COALESCE(u.full_name, a.username, '—') AS who, a.event AS kind, NULL AS text
			FROM auth_audit a LEFT JOIN app_user u ON u.id = a.user_id
			UNION ALL
			SELECT c.created_at, COALESCE(u.full_name, 'System'), 'COMPLIANCE',
			       initcap(lower(replace(c.action, '_', ' '))) || ' ' || lower(replace(c.entity, '_', ' ')) || ' #' || c.entity_id
			FROM compliance_audit c LEFT JOIN app_user u ON u.id = c.user_id
			UNION ALL
			SELECT created_at, user_name, 'ACTIVITY', action FROM activity_log
			""";

	private final JdbcClient jdbc;

	public AuditLogService(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	public Map<String, Object> list(SessionUser me, String search, int page, int size) {
		UserAdminService.requireAdmin(me);
		String q = search == null || search.isBlank() ? null : "%" + search.trim().toLowerCase(java.util.Locale.ROOT) + "%";
		String filtered = "SELECT * FROM (SELECT at, who, CASE kind " + signInLabels()
				+ " ELSE text END AS action FROM (" + ENTRIES + ") e) x"
				+ " WHERE CAST(:q AS text) IS NULL OR lower(who) LIKE :q OR lower(action) LIKE :q";
		List<Entry> items = jdbc.sql(filtered + " ORDER BY at DESC LIMIT :limit OFFSET :offset")
			.param("q", q)
			.param("limit", size)
			.param("offset", (long) page * size)
			.query((rs, n) -> new Entry(rs.getObject("at", OffsetDateTime.class), rs.getString("who"),
					rs.getString("action")))
			.list();
		long total = jdbc.sql("SELECT count(*) FROM (" + filtered + ") t").param("q", q).query(Long.class).single();
		return Map.of("items", items, "total", total, "page", page, "size", size);
	}

	private static String signInLabels() {
		StringBuilder sql = new StringBuilder();
		SIGN_IN.forEach((event, label) -> sql.append(" WHEN '").append(event).append("' THEN '").append(label).append("'"));
		return sql.toString();
	}
}
