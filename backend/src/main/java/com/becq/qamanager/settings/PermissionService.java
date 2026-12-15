package com.becq.qamanager.settings;

import java.util.Collection;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;

import com.becq.qamanager.auth.SessionUser;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * What a user may do in each module, from their role's permissions. Administrators may do everything. The role
 * checks inside each module still apply on top.
 */
@Service
public class PermissionService {

	static final String ADMIN = "ADMIN";

	private final JdbcClient jdbc;

	public PermissionService(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/** Module → actions, read in one query. Modules without any action are left out. */
	public Map<AppModule, Set<PermissionAction>> permissionsOf(SessionUser user) {
		Map<AppModule, Set<PermissionAction>> out = new EnumMap<>(AppModule.class);
		if (user == null) {
			return out;
		}
		if (ADMIN.equals(user.role())) {
			for (AppModule module : AppModule.values()) {
				out.put(module, EnumSet.allOf(PermissionAction.class));
			}
			return out;
		}
		jdbc.sql("""
				SELECT rp.module, rp.action FROM app_user u JOIN role_permission rp ON rp.role_id = u.role_id
				WHERE u.id = :id""")
			.param("id", user.id())
			.query((rs, n) -> new String[] { rs.getString("module"), rs.getString("action") })
			.list()
			.forEach(row -> AppModule.ofKey(row[0])
				.ifPresent(m -> PermissionAction.of(row[1])
					.ifPresent(a -> out.computeIfAbsent(m, k -> EnumSet.noneOf(PermissionAction.class)).add(a))));
		return out;
	}

	/** The user's role: id and name. */
	public Map<String, Object> roleOf(SessionUser user) {
		return jdbc.sql("SELECT r.id, r.name FROM app_user u JOIN role r ON r.id = u.role_id WHERE u.id = :id")
			.param("id", user.id())
			.query((rs, n) -> Map.<String, Object>of("id", rs.getLong("id"), "name", rs.getString("name")))
			.optional()
			.orElse(Map.of());
	}

	public boolean has(SessionUser user, AppModule module, PermissionAction action) {
		return hasAny(permissionsOf(user), Set.of(module), action);
	}

	/** True when the permissions allow the action on at least one of the modules. */
	static boolean hasAny(Map<AppModule, Set<PermissionAction>> permissions, Collection<AppModule> modules,
			PermissionAction action) {
		return modules.stream().anyMatch(m -> permissions.getOrDefault(m, Set.of()).contains(action));
	}
}
