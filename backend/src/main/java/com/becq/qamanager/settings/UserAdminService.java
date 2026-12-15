package com.becq.qamanager.settings;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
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

/** Sign-in accounts: who may sign in, with which role, and which modules they see. Administrators only. */
@Service
public class UserAdminService {

	/** Roles allowed by app_user_role_valid. */
	static final Map<String, String> ROLES = Map.of("ADMIN", "Administrator", "TECHNICAL_MANAGER", "Technical Manager",
			"QUALITY_MANAGER", "Quality Manager",
			"ENGINEER", "QA Engineer", "ACCOUNTS", "Accounts", "VIEWER", "Viewer");
	private static final Pattern USERNAME = Pattern.compile("[a-z0-9._-]{3,64}");
	private static final int MAX_NAME = 120;

	public record UserForm(String name, String username, String role, Boolean active, List<String> modules,
			String password) {

		@Override
		public String toString() {
			return "UserForm[username=" + username + ", role=" + role + "]";
		}
	}

	private final JdbcClient jdbc;
	private final PasswordEncoder passwordEncoder;
	private final ModuleAccess modules;
	private final ActivityLog activity;
	private final ObjectProvider<FindByIndexNameSessionRepository<?>> sessions;

	public UserAdminService(JdbcClient jdbc, PasswordEncoder passwordEncoder, ModuleAccess modules,
			ActivityLog activity, ObjectProvider<FindByIndexNameSessionRepository<?>> sessions) {
		this.jdbc = jdbc;
		this.passwordEncoder = passwordEncoder;
		this.modules = modules;
		this.activity = activity;
		this.sessions = sessions;
	}

	public List<Map<String, Object>> list(SessionUser me) {
		requireAdmin(me);
		List<Map<String, Object>> users = new ArrayList<>(jdbc.sql("""
				SELECT id, username, full_name AS name, role, active, last_login_at AS "lastLoginAt",
				       locked_until > now() AS locked
				FROM app_user ORDER BY active DESC, full_name""")
			.query((rs, n) -> {
				Map<String, Object> row = new java.util.LinkedHashMap<>();
				row.put("id", rs.getLong("id"));
				row.put("username", rs.getString("username"));
				row.put("name", rs.getString("name"));
				row.put("role", rs.getString("role"));
				row.put("active", rs.getBoolean("active"));
				row.put("locked", rs.getBoolean("locked"));
				row.put("lastLoginAt", rs.getObject("lastLoginAt", java.time.OffsetDateTime.class));
				return row;
			})
			.list());
		users.forEach(u -> u.put("modules", modules.modulesOf(new SessionUser((long) u.get("id"),
				(String) u.get("username"), (String) u.get("name"), (String) u.get("role"))).stream()
			.map(AppModule::key)
			.toList()));
		return users;
	}

	@Transactional
	public Map<String, Object> create(UserForm form, SessionUser me) {
		requireAdmin(me);
		String username = username(form.username());
		String name = name(form.name());
		String role = role(form.role());
		PasswordPolicy.validate(form.password(), username).ifPresent(reason -> {
			throw ApiException.invalid("password", reason);
		});
		long id;
		try {
			id = jdbc.sql("""
					INSERT INTO app_user (username, full_name, role, password_hash, active)
					VALUES (:username, :name, :role, :hash, :active) RETURNING id""")
				.param("username", username)
				.param("name", name)
				.param("role", role)
				.param("hash", passwordEncoder.encode(form.password()))
				.param("active", !Boolean.FALSE.equals(form.active()))
				.query(Long.class)
				.single();
		}
		catch (DuplicateKeyException ex) {
			throw ApiException.conflict("username", "That username is already taken");
		}
		modules.replace(id, moduleSet(form.modules()));
		activity.record(me, "Added user " + username + " (" + ROLES.get(role) + ")");
		return Map.of("id", id);
	}

	/** Changes name, role, active and modules. The username and password are not changed here. */
	@Transactional
	public void update(long id, UserForm form, SessionUser me) {
		requireAdmin(me);
		Map<String, Object> current = find(id);
		String name = name(form.name());
		String role = role(form.role());
		boolean active = !Boolean.FALSE.equals(form.active());
		boolean wasActiveAdmin = "ADMIN".equals(current.get("role")) && (boolean) current.get("active");
		if (wasActiveAdmin && (!"ADMIN".equals(role) || !active) && activeAdmins() <= 1) {
			throw ApiException.invalid("role", "At least one active administrator is needed");
		}
		if (id == me.id() && (!"ADMIN".equals(role) || !active)) {
			throw ApiException.invalid("role", "You can't remove your own administrator access");
		}
		jdbc.sql("UPDATE app_user SET full_name = :name, role = :role, active = :active, updated_at = now() WHERE id = :id")
			.param("name", name)
			.param("role", role)
			.param("active", active)
			.param("id", id)
			.update();
		modules.replace(id, "ADMIN".equals(role) ? EnumSet.noneOf(AppModule.class) : moduleSet(form.modules()));
		String username = (String) current.get("username");
		if (!active || !role.equals(current.get("role"))) {
			endSessions(username);
		}
		activity.record(me, "Updated user " + username + (active ? "" : " (disabled)"));
	}

	/** Sets a new password, unlocks the account and signs the user out everywhere. */
	@Transactional
	public void resetPassword(long id, String password, SessionUser me) {
		requireAdmin(me);
		String username = (String) find(id).get("username");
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

	private Map<String, Object> find(long id) {
		return jdbc.sql("SELECT username, role, active FROM app_user WHERE id = :id")
			.param("id", id)
			.query((rs, n) -> Map.<String, Object>of("username", rs.getString("username"), "role", rs.getString("role"),
					"active", rs.getBoolean("active")))
			.optional()
			.orElseThrow(() -> ApiException.notFound("User not found"));
	}

	private int activeAdmins() {
		return jdbc.sql("SELECT count(*) FROM app_user WHERE role = 'ADMIN' AND active").query(Integer.class).single();
	}

	private void endSessions(String username) {
		FindByIndexNameSessionRepository<?> repository = sessions.getIfAvailable();
		if (repository != null) {
			repository.findByPrincipalName(username).keySet().forEach(repository::deleteById);
		}
	}

	static void requireAdmin(SessionUser me) {
		if (me == null || !"ADMIN".equals(me.role())) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Only an administrator can manage users and settings", null);
		}
	}

	private static String username(String value) {
		String username = value == null ? "" : value.trim().toLowerCase(java.util.Locale.ROOT);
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

	private static String role(String value) {
		if (value == null || !ROLES.containsKey(value)) {
			throw ApiException.invalid("role", "Choose a role");
		}
		return value;
	}

	static Set<AppModule> moduleSet(List<String> keys) {
		Set<AppModule> set = EnumSet.noneOf(AppModule.class);
		if (keys != null) {
			for (String key : keys) {
				set.add(AppModule.ofKey(key).orElseThrow(() -> ApiException.invalid("modules", "Unknown module " + key)));
			}
		}
		return set;
	}
}
