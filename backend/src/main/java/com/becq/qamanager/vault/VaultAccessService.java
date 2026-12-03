package com.becq.qamanager.vault;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

import com.becq.qamanager.auth.ClientInfo;
import com.becq.qamanager.auth.SessionUser;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Who may use Password Management: every Admin, and the users an Admin has ticked. Roles are read from the
 * database each time, because a session may be older than a change to the account.
 */
@Service
public class VaultAccessService {

	/** lockedUntil is set while the user is locked out after too many wrong tries. */
	public record Member(long id, String name, String role, boolean allowed, OffsetDateTime lockedUntil) {
	}

	private final JdbcClient jdbc;
	private final VaultAudit audit;

	public VaultAccessService(JdbcClient jdbc, VaultAudit audit) {
		this.jdbc = jdbc;
		this.audit = audit;
	}

	public boolean isAllowed(SessionUser user) {
		return user != null && jdbc.sql("""
				SELECT count(*) FROM app_user u
				WHERE u.id = :id AND u.active
				  AND (u.role = 'ADMIN' OR EXISTS (SELECT 1 FROM vault_access a WHERE a.user_id = u.id))""")
			.param("id", user.id())
			.query(Long.class)
			.single() == 1;
	}

	public void requireAllowed(SessionUser user) {
		if (!isAllowed(user)) {
			throw new VaultException(HttpStatus.FORBIDDEN, "You do not have access to Password Management", null);
		}
	}

	public void requireAdmin(SessionUser user) {
		boolean admin = user != null && jdbc.sql("SELECT count(*) FROM app_user WHERE id = :id AND active AND role = 'ADMIN'")
			.param("id", user.id())
			.query(Long.class)
			.single() == 1;
		if (!admin) {
			throw new VaultException(HttpStatus.FORBIDDEN, "Only an Administrator can do this", null);
		}
	}

	public List<Member> members(SessionUser user) {
		requireAdmin(user);
		return jdbc.sql("""
				SELECT u.id, u.full_name, u.role, u.role = 'ADMIN' OR a.user_id IS NOT NULL AS allowed,
				       CASE WHEN t.locked_until > now() THEN t.locked_until END AS locked_until
				FROM app_user u
				LEFT JOIN vault_access a ON a.user_id = u.id
				LEFT JOIN vault_attempt t ON t.user_id = u.id
				WHERE u.active
				ORDER BY u.role <> 'ADMIN', u.full_name, u.id""")
			.query((rs, n) -> new Member(rs.getLong("id"), rs.getString("full_name"), rs.getString("role"),
					rs.getBoolean("allowed"), rs.getObject("locked_until", OffsetDateTime.class)))
			.list();
	}

	public void grant(SessionUser user, long userId, ClientInfo from) {
		requireAdmin(user);
		boolean exists = jdbc.sql("SELECT count(*) FROM app_user WHERE id = :id AND active AND role <> 'ADMIN'")
			.param("id", userId)
			.query(Long.class)
			.single() == 1;
		if (!exists) {
			throw new VaultException(HttpStatus.NOT_FOUND, "User not found", null);
		}
		if (jdbc.sql("INSERT INTO vault_access (user_id, granted_by) VALUES (:id, :by) ON CONFLICT (user_id) DO NOTHING")
			.param("id", userId)
			.param("by", user.id())
			.update() == 1) {
			audit.record(user, "ACCESS_GRANTED", from, Map.of("userId", userId));
		}
	}

	public void revoke(SessionUser user, long userId, ClientInfo from) {
		requireAdmin(user);
		if (jdbc.sql("DELETE FROM vault_access WHERE user_id = :id").param("id", userId).update() == 1) {
			audit.record(user, "ACCESS_REVOKED", from, Map.of("userId", userId));
		}
	}
}
