package com.becq.qamanager.settings;

import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

import com.becq.qamanager.auth.PasswordPolicy;
import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Sign-in accounts: who may sign in and with which role. app_user.role always follows the role's base role.
 * Administrators only.
 */
@Service
public class UserAdminService {

	private static final Pattern USERNAME = Pattern.compile("[a-z0-9._-]{3,64}");
	private static final int MAX_NAME = 120;
	private static final String ADMIN = "ADMIN";

	public record UserForm(String name, String username, Long roleId, Boolean active, String password) {

		@Override
		public String toString() {
			return "UserForm[username=" + username + ", roleId=" + roleId + "]";
		}
	}

	/** A user's role as stored: its id, name and base role. */
	record Role(long id, String name, String baseRole) {
	}

	private record Current(String username, Role role, boolean active) {
	}

	private final JdbcClient jdbc;
	private final PasswordEncoder passwordEncoder;
	private final ActivityLog activity;
	private final ObjectProvider<FindByIndexNameSessionRepository<?>> sessions;

	public UserAdminService(JdbcClient jdbc, PasswordEncoder passwordEncoder, ActivityLog activity,
			ObjectProvider<FindByIndexNameSessionRepository<?>> sessions) {
		this.jdbc = jdbc;
		this.passwordEncoder = passwordEncoder;
		this.activity = activity;
		this.sessions = sessions;
	}

	public List<Map<String, Object>> list(SessionUser me) {
		requireAdmin(me);
		return jdbc.sql("""
				SELECT u.id, u.username, u.full_name AS name, u.role, u.role_id, r.name AS role_name, u.active,
				       u.last_login_at, u.locked_until > now() AS locked
				FROM app_user u JOIN role r ON r.id = u.role_id
				ORDER BY u.active DESC, u.full_name""")
			.query((rs, n) -> {
				Map<String, Object> row = new LinkedHashMap<>();
				row.put("id", rs.getLong("id"));
				row.put("username", rs.getString("username"));
				row.put("name", rs.getString("name"));
				row.put("role", rs.getString("role"));
				row.put("roleId", rs.getLong("role_id"));
				row.put("roleName", rs.getString("role_name"));
				row.put("active", rs.getBoolean("active"));
				row.put("locked", rs.getBoolean("locked"));
				row.put("lastLoginAt", rs.getObject("last_login_at", OffsetDateTime.class));
				return row;
			})
			.list();
	}

	@Transactional
	public Map<String, Object> create(UserForm form, SessionUser me) {
		requireAdmin(me);
		String username = username(form.username());
		String name = name(form.name());
		Role role = role(form.roleId());
		PasswordPolicy.validate(form.password(), username).ifPresent(reason -> {
			throw ApiException.invalid("password", reason);
		});
		long id;
		try {
			id = jdbc.sql("""
					INSERT INTO app_user (username, full_name, role, role_id, password_hash, active)
					VALUES (:username, :name, :role, :roleId, :hash, :active) RETURNING id""")
				.param("username", username)
				.param("name", name)
				.param("role", role.baseRole())
				.param("roleId", role.id())
				.param("hash", passwordEncoder.encode(form.password()))
				.param("active", !Boolean.FALSE.equals(form.active()))
				.query(Long.class)
				.single();
		}
		catch (DuplicateKeyException ex) {
			throw ApiException.conflict("username", "That username is already taken");
		}
		activity.record(me, "Added user " + username + " (" + role.name() + ")");
		return Map.of("id", id);
	}

	/** Changes name, role and status. The username and password are not changed here. */
	@Transactional
	public void update(long id, UserForm form, SessionUser me) {
		requireAdmin(me);
		Current current = find(id);
		String name = name(form.name());
		Role role = role(form.roleId());
		boolean active = !Boolean.FALSE.equals(form.active());
		save(id, current, name, role, active, me);
		activity.record(me, "Updated user " + current.username()
				+ (role.id() == current.role().id() ? "" : " (role " + role.name() + ")") + (active ? "" : " (disabled)"));
	}

	/** The status switch on the users list. */
	@Transactional
	public void setActive(long id, boolean active, SessionUser me) {
		requireAdmin(me);
		Current current = find(id);
		save(id, current, null, current.role(), active, me);
		activity.record(me, (active ? "Enabled user " : "Disabled user ") + current.username());
	}

	private void save(long id, Current current, String name, Role role, boolean active, SessionUser me) {
		requireAdminsRemain(current.role().baseRole(), current.active(), role.baseRole(), active, activeAdmins());
		requireNotSelf(id == me.id(), role.baseRole(), active);
		jdbc.sql("""
				UPDATE app_user SET full_name = COALESCE(:name, full_name), role = :role, role_id = :roleId,
				       active = :active, updated_at = now()
				WHERE id = :id""")
			.param("name", name)
			.param("role", role.baseRole())
			.param("roleId", role.id())
			.param("active", active)
			.param("id", id)
			.update();
		if (!active || role.id() != current.role().id()) {
			endSessions(current.username());
		}
	}

	/** Sets a new password, unlocks the account and signs the user out everywhere. */
	@Transactional
	public void resetPassword(long id, String password, SessionUser me) {
		requireAdmin(me);
		String username = find(id).username();
		PasswordPolicy.validate(password, username).ifPresent(reason -> {
			throw ApiException.invalid("password", reason);
		});
		jdbc.sql("""
				UPDATE app_user SET password_hash = :hash, failed_attempts = 0, locked_until = NULL, updated_at = now()
				WHERE id = :id""")
			.param("hash", passwordEncoder.encode(password))
			.param("id", id)
			.update();
		endSessions(username);
		activity.record(me, "Reset the password of " + username);
	}

	/* ---------- Rules (pure, unit-tested) ---------- */

	/** At least one active administrator stays. */
	static void requireAdminsRemain(String wasRole, boolean wasActive, String role, boolean active, int activeAdmins) {
		boolean wasActiveAdmin = ADMIN.equals(wasRole) && wasActive;
		if (wasActiveAdmin && (!ADMIN.equals(role) || !active) && activeAdmins <= 1) {
			throw ApiException.invalid("roleId", "At least one active administrator is needed");
		}
	}

	/** An administrator can't demote or disable themselves. */
	static void requireNotSelf(boolean self, String role, boolean active) {
		if (self && (!ADMIN.equals(role) || !active)) {
			throw ApiException.invalid("roleId", "You can't remove your own administrator access");
		}
	}

	/* ---------- Helpers ---------- */

	private Current find(long id) {
		return jdbc.sql("""
				SELECT u.username, u.active, r.id AS role_id, r.name, r.base_role
				FROM app_user u JOIN role r ON r.id = u.role_id WHERE u.id = :id""")
			.param("id", id)
			.query((rs, n) -> new Current(rs.getString("username"),
					new Role(rs.getLong("role_id"), rs.getString("name"), rs.getString("base_role")), rs.getBoolean("active")))
			.optional()
			.orElseThrow(() -> ApiException.notFound("User not found"));
	}

	private Role role(Long roleId) {
		if (roleId == null) {
			throw ApiException.invalid("roleId", "Choose a role");
		}
		return jdbc.sql("SELECT id, name, base_role FROM role WHERE id = :id")
			.param("id", roleId)
			.query((rs, n) -> new Role(rs.getLong("id"), rs.getString("name"), rs.getString("base_role")))
			.optional()
			.orElseThrow(() -> ApiException.invalid("roleId", "Choose a role"));
	}

	private int activeAdmins() {
		return jdbc.sql("SELECT count(*) FROM app_user WHERE role = 'ADMIN' AND active").query(Integer.class).single();
	}

	/** Signs the user out everywhere. */
	void endSessions(String username) {
		FindByIndexNameSessionRepository<?> repository = sessions.getIfAvailable();
		if (repository != null) {
			repository.findByPrincipalName(username).keySet().forEach(repository::deleteById);
		}
	}

	static void requireAdmin(SessionUser me) {
		if (me == null || !ADMIN.equals(me.role())) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Only an administrator can manage users and settings", null);
		}
	}

	private static String username(String value) {
		String username = value == null ? "" : value.trim().toLowerCase(Locale.ROOT);
		if (!USERNAME.matcher(username).matches()) {
			throw ApiException.invalid("username", "Use 3–64 lowercase letters, digits, dot, dash or underscore");
		}
		return username;
	}

	private static String name(String value) {
		String name = value == null ? "" : value.trim();
		if (name.isEmpty() || name.length() > MAX_NAME) {
			throw ApiException.invalid("name", "Enter the full name (up to " + MAX_NAME + " characters)");
		}
		return name;
	}
}
