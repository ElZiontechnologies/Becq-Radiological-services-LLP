package com.becq.qamanager.settings;

import java.sql.Types;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.Checks;

import jakarta.validation.constraints.Size;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** One list of who did what, from every module's log, with filters and a CSV export. Administrators only. */
@Service
public class AuditLogService {

	public record Entry(OffsetDateTime at, String user, String module, String action, String record, String text) {
	}

	/** Each part is optional. {@code record}: the kind of record or its number, e.g. "client" or "12". */
	public record Filter(@Size(max = 100) String q, @Size(max = 100) String user, @Size(max = 100) String module, @Size(max = 100) String action, @Size(max = 100) String record,
			@DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
			@DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
	}

	private static final int EXPORT_ROWS = 50_000;
	private static final DateTimeFormatter WHEN = DateTimeFormatter.ofPattern("dd-MM-yyyy HH:mm:ss");
	private static final ZoneId INDIA = ZoneId.of("Asia/Kolkata");

	/**
	 * Every log as one: when, who, which module, what was done and to which record. Details are left out but for a
	 * reason that was given, so no password or other secret can show.
	 */
	private static final String ENTRIES = """
			SELECT a.created_at AS at, COALESCE(u.full_name, a.username, '—') AS who, 'Sign-in' AS module,
			       CASE a.event WHEN 'LOGIN_SUCCESS' THEN 'Signed in' WHEN 'LOGIN_FAILED' THEN 'Failed sign-in'
			                    WHEN 'LOGIN_LOCKED' THEN 'Locked' WHEN 'LOGIN_THROTTLED' THEN 'Slowed down'
			                    WHEN 'LOGOUT' THEN 'Signed out' WHEN 'ADMIN_CREATED' THEN 'Created'
			                    ELSE initcap(lower(replace(a.event, '_', ' '))) END AS action,
			       '' AS record,
			       CASE a.event WHEN 'LOGIN_LOCKED' THEN 'Account locked after failed sign-ins'
			                    WHEN 'LOGIN_THROTTLED' THEN 'Sign-in slowed down after repeated failures'
			                    WHEN 'ADMIN_CREATED' THEN 'Created the first administrator' ELSE '' END AS text
			FROM auth_audit a LEFT JOIN app_user u ON u.id = a.user_id
			UNION ALL
			SELECT c.created_at, COALESCE(u.full_name, 'System'), 'Compliance',
			       upper(left(c.action, 1)) || lower(replace(substr(c.action, 2), '_', ' ')),
			       upper(left(c.entity, 1)) || lower(replace(substr(c.entity, 2), '_', ' ')) || ' #' || c.entity_id, ''
			FROM compliance_audit c LEFT JOIN app_user u ON u.id = c.user_id
			UNION ALL
			SELECT m.created_at, COALESCE(u.full_name, 'System'),
			       CASE m.entity WHEN 'CLIENT' THEN 'Clients' WHEN 'EQUIPMENT' THEN 'Equipment' WHEN 'SRF' THEN 'SRF'
			                     WHEN 'SERVICE_REQUEST' THEN 'Service requests' WHEN 'VISIT' THEN 'Scheduler' ELSE 'Accounts' END,
			       upper(left(m.action, 1)) || lower(replace(substr(m.action, 2), '_', ' ')),
			       CASE m.entity WHEN 'SRF' THEN 'SRF' ELSE upper(left(m.entity, 1)) || lower(replace(substr(m.entity, 2), '_', ' ')) END
			           || ' #' || m.entity_id,
			       COALESCE(m.details ->> 'reason', '')
			FROM crm_audit m LEFT JOIN app_user u ON u.id = m.user_id
			UNION ALL
			SELECT v.created_at, COALESCE(u.full_name, v.username), 'Credential Manager',
			       upper(left(v.action, 1)) || lower(replace(substr(v.action, 2), '_', ' ')),
			       CASE WHEN v.credential_id IS NULL THEN '' ELSE 'Credential #' || v.credential_id END, ''
			FROM vault_audit v LEFT JOIN app_user u ON u.id = v.user_id
			UNION ALL
			SELECT created_at, user_name, 'Settings & staff', split_part(action, ' ', 1), '', action FROM activity_log
			""";

	private static final String FILTERED = "SELECT * FROM (" + ENTRIES + """
			) e
			WHERE (CAST(:q AS text) IS NULL OR lower(who) LIKE :q OR lower(action) LIKE :q OR lower(text) LIKE :q
			       OR lower(record) LIKE :q OR lower(module) LIKE :q)
			  AND (CAST(:user AS text) IS NULL OR who = :user)
			  AND (CAST(:module AS text) IS NULL OR module = :module)
			  AND (CAST(:action AS text) IS NULL OR action = :action)
			  AND (CAST(:record AS text) IS NULL OR lower(record) LIKE :record)
			  AND (CAST(:from AS date) IS NULL OR at >= CAST(:from AS date)::timestamp AT TIME ZONE 'Asia/Kolkata')
			  AND (CAST(:to AS date) IS NULL OR at < (CAST(:to AS date) + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
			""";

	private final JdbcClient jdbc;
	private final ActivityLog activity;

	public AuditLogService(JdbcClient jdbc, ActivityLog activity) {
		this.jdbc = jdbc;
		this.activity = activity;
	}

	public Map<String, Object> list(SessionUser me, Filter filter, int page, int size) {
		UserAdminService.requireAdmin(me);
		List<Entry> items = rows(filter, size, (long) page * size);
		long total = bind("SELECT count(*) FROM (" + FILTERED + ") t", filter).query(Long.class).single();
		return Map.of("items", items, "total", total, "page", page, "size", size);
	}

	/** What the filters can be set to: the users, modules and actions (by module) that are in the log. */
	public Map<String, Object> options(SessionUser me) {
		UserAdminService.requireAdmin(me);
		Map<String, List<String>> actions = new TreeMap<>();
		jdbc.sql("SELECT DISTINCT module, action FROM (" + ENTRIES + ") e ORDER BY module, action")
			.query(rs -> {
				actions.computeIfAbsent(rs.getString("module"), m -> new ArrayList<>()).add(rs.getString("action"));
			});
		return Map.of("users", jdbc.sql("SELECT DISTINCT who FROM (" + ENTRIES + ") e ORDER BY who").query(String.class).list(),
				"actions", actions);
	}

	/** The filtered log as CSV, newest first; the export is itself logged. */
	@Transactional
	public String export(SessionUser me, Filter filter) {
		UserAdminService.requireAdmin(me);
		StringBuilder csv = new StringBuilder("\uFEFF\"When\",\"User\",\"Module\",\"Action\",\"Record\",\"Details\"\r\n");
		List<Entry> rows = rows(filter, EXPORT_ROWS, 0);
		for (Entry e : rows) {
			csv.append(cell(WHEN.format(e.at().atZoneSameInstant(INDIA)))).append(',').append(cell(e.user())).append(',')
				.append(cell(e.module())).append(',').append(cell(e.action())).append(',').append(cell(e.record())).append(',')
				.append(cell(e.text())).append("\r\n");
		}
		activity.record(me, "Exported " + rows.size() + " audit log entries");
		return csv.toString();
	}

	/** Quoted, and never a cell that Excel would run as a formula. */
	private static String cell(String value) {
		String text = value == null ? "" : value;
		if (!text.isEmpty() && "=+-@\t\r".indexOf(text.charAt(0)) >= 0) {
			text = "'" + text;
		}
		return "\"" + text.replace("\"", "\"\"") + "\"";
	}

	private List<Entry> rows(Filter filter, int limit, long offset) {
		return bind(FILTERED + " ORDER BY at DESC LIMIT :limit OFFSET :offset", filter)
			.param("limit", limit)
			.param("offset", offset)
			.query((rs, n) -> new Entry(rs.getObject("at", OffsetDateTime.class), rs.getString("who"), rs.getString("module"),
					rs.getString("action"), rs.getString("record"), rs.getString("text")))
			.list();
	}

	private JdbcClient.StatementSpec bind(String sql, Filter f) {
		return jdbc.sql(sql)
			.param("q", Checks.like(f.q()), Types.VARCHAR)
			.param("user", Checks.blankToNull(f.user()), Types.VARCHAR)
			.param("module", Checks.blankToNull(f.module()), Types.VARCHAR)
			.param("action", Checks.blankToNull(f.action()), Types.VARCHAR)
			.param("record", Checks.like(f.record()), Types.VARCHAR)
			.param("from", f.from(), Types.DATE)
			.param("to", f.to(), Types.DATE);
	}
}
