package com.becq.qamanager.settings;

import java.util.ArrayList;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Roles and their permissions. Built-in roles (one per base role) can't be deleted; the Administrator role always has
 * every permission and can't be changed, so nobody is locked out. A custom role is based on a built-in role: its
 * users keep that base role, so each module's own role checks still apply, and its permissions only narrow them.
 * Administrators only.
 */
@Service
public class RoleAdminService {

	/** Base roles allowed by app_user_role_valid and role_base_valid, in the order they are offered. */
	static final Map<String, String> BASE_ROLES;
	static {
		Map<String, String> roles = new LinkedHashMap<>();
		roles.put("ADMIN", "Administrator");
		roles.put("TECHNICAL_MANAGER", "Technical Manager");
		roles.put("QUALITY_MANAGER", "Quality Manager");
		roles.put("ENGINEER", "QA Engineer");
		roles.put("REPORT_STAFF", "Office / Report Staff");
		roles.put("ACCOUNTS", "Accounts");
		roles.put("VIEWER", "Viewer");
		BASE_ROLES = java.util.Collections.unmodifiableMap(roles);
	}

	static final String ADMIN = "ADMIN";
	private static final int MAX_NAME = 80;
	private static final int MAX_DESCRIPTION = 300;

	record RoleRow(long id, String key, String name, String baseRole, boolean builtIn, String description) {

		boolean isAdministrator() {
			return builtIn && ADMIN.equals(baseRole);
		}
	}

	public record RoleForm(String name, String baseRole, String description) {
	}

	private final JdbcClient jdbc;
	private final ActivityLog activity;
	private final UserAdminService users;

	public RoleAdminService(JdbcClient jdbc, ActivityLog activity, UserAdminService users) {
		this.jdbc = jdbc;
		this.activity = activity;
		this.users = users;
	}

	/** Every role with how many users have it: built-in roles first, in base-role order, then custom roles by name. */
	public List<Map<String, Object>> list(SessionUser me) {
		UserAdminService.requireAdmin(me);
		return jdbc.sql("""
				SELECT r.id, r.key, r.name, r.base_role, r.built_in, r.description,
				       (SELECT count(*) FROM app_user u WHERE u.role_id = r.id) AS users
				FROM role r ORDER BY r.built_in DESC, r.name""")
			.query((rs, n) -> {
				RoleRow role = new RoleRow(rs.getLong("id"), rs.getString("key"), rs.getString("name"),
						rs.getString("base_role"), rs.getBoolean("built_in"), rs.getString("description"));
				Map<String, Object> row = view(role);
				row.put("users", rs.getInt("users"));
				return row;
			})
			.list()
			.stream()
			.sorted(java.util.Comparator.comparing((Map<String, Object> r) -> !(boolean) r.get("builtIn"))
				.thenComparing(r -> (boolean) r.get("builtIn")
						? List.copyOf(BASE_ROLES.keySet()).indexOf((String) r.get("baseRole")) : 0)
				.thenComparing(r -> ((String) r.get("name")).toLowerCase(Locale.ROOT)))
			.toList();
	}

	@Transactional
	public Map<String, Object> create(RoleForm form, SessionUser me) {
		UserAdminService.requireAdmin(me);
		String name = name(form.name());
		String base = customBase(form.baseRole());
		String description = description(form.description());
		long id;
		try {
			id = jdbc.sql("""
					INSERT INTO role (key, name, base_role, built_in, description)
					VALUES (:key, :name, :base, false, :description) RETURNING id""")
				.param("key", freeKey(name))
				.param("name", name)
				.param("base", base)
				.param("description", description)
				.query(Long.class)
				.single();
		}
		catch (DuplicateKeyException ex) {
			throw ApiException.conflict("name", "A role with that name already exists");
		}
		activity.record(me, "Added role " + name + " (based on " + BASE_ROLES.get(base) + ")");
		return Map.of("id", id);
	}

	/** Renames a role, changes its description and, for a custom role, its base role. */
	@Transactional
	public void update(long id, RoleForm form, SessionUser me) {
		UserAdminService.requireAdmin(me);
		RoleRow current = find(id);
		requireEditable(current);
		String name = name(form.name());
		String description = description(form.description());
		String base = current.builtIn() ? current.baseRole() : customBase(form.baseRole());
		if (current.builtIn() && form.baseRole() != null && !form.baseRole().equals(current.baseRole())) {
			throw ApiException.invalid("baseRole", "A built-in role's base can't change");
		}
		try {
			jdbc.sql("""
					UPDATE role SET name = :name, base_role = :base, description = :description, updated_at = now()
					WHERE id = :id""")
				.param("name", name)
				.param("base", base)
				.param("description", description)
				.param("id", id)
				.update();
		}
		catch (DuplicateKeyException ex) {
			throw ApiException.conflict("name", "A role with that name already exists");
		}
		if (!base.equals(current.baseRole())) {
			// Its users take the new base role, and sign in again so their session carries it.
			List<String> usernames = jdbc.sql("SELECT username FROM app_user WHERE role_id = :id")
				.param("id", id)
				.query(String.class)
				.list();
			jdbc.sql("UPDATE app_user SET role = :base, updated_at = now() WHERE role_id = :id")
				.param("base", base)
				.param("id", id)
				.update();
			usernames.forEach(users::endSessions);
		}
		activity.record(me, "Updated role " + name + (base.equals(current.baseRole()) ? ""
				: " (now based on " + BASE_ROLES.get(base) + ")"));
	}

	@Transactional
	public void delete(long id, SessionUser me) {
		UserAdminService.requireAdmin(me);
		RoleRow role = find(id);
		int count = jdbc.sql("SELECT count(*) FROM app_user WHERE role_id = :id").param("id", id).query(Integer.class).single();
		requireDeletable(role, count);
		jdbc.sql("DELETE FROM role WHERE id = :id").param("id", id).update();
		activity.record(me, "Deleted role " + role.name());
	}

	public Map<String, Object> permissions(long id, SessionUser me) {
		UserAdminService.requireAdmin(me);
		RoleRow role = find(id);
		Map<String, Object> out = new LinkedHashMap<>();
		out.put("role", view(role));
		out.put("permissions", keys(role.isAdministrator() ? all() : stored(id)));
		return out;
	}

	/** Replaces the role's whole set of permissions. Any action on a module brings View on it too. */
	@Transactional
	public void replacePermissions(long id, Map<String, List<String>> body, SessionUser me) {
		UserAdminService.requireAdmin(me);
		RoleRow role = find(id);
		requireEditable(role);
		Map<AppModule, Set<PermissionAction>> wanted = parse(body);
		jdbc.sql("DELETE FROM role_permission WHERE role_id = :id").param("id", id).update();
		int count = 0;
		for (Map.Entry<AppModule, Set<PermissionAction>> e : wanted.entrySet()) {
			for (PermissionAction action : e.getValue()) {
				jdbc.sql("INSERT INTO role_permission (role_id, module, action) VALUES (:id, :module, :action)")
					.param("id", id)
					.param("module", e.getKey().key())
					.param("action", action.name())
					.update();
				count++;
			}
		}
		jdbc.sql("UPDATE role SET updated_at = now() WHERE id = :id").param("id", id).update();
		activity.record(me, "Changed the permissions of role " + role.name() + " (" + count + " of "
				+ AppModule.values().length * PermissionAction.values().length + ")");
	}

	/* ---------- Rules (pure, unit-tested) ---------- */

	static void requireEditable(RoleRow role) {
		if (role.isAdministrator()) {
			throw ApiException.invalid(null, "The Administrator role always has every permission and can't be changed");
		}
	}

	static void requireDeletable(RoleRow role, int users) {
		if (role.builtIn()) {
			throw ApiException.invalid(null, "A built-in role can't be deleted");
		}
		if (users > 0) {
			throw ApiException.conflict(null, "Move its " + users + " user" + (users == 1 ? "" : "s")
					+ " to another role before deleting it");
		}
	}

	/** A custom role is based on any built-in role but Administrator, which can't be narrowed. */
	static String customBase(String value) {
		if (value == null || !BASE_ROLES.containsKey(value)) {
			throw ApiException.invalid("baseRole", "Choose the role it is based on");
		}
		if (ADMIN.equals(value)) {
			throw ApiException.invalid("baseRole", "A custom role can't be based on Administrator");
		}
		return value;
	}

	static Map<AppModule, Set<PermissionAction>> parse(Map<String, List<String>> body) {
		Map<AppModule, Set<PermissionAction>> out = new EnumMap<>(AppModule.class);
		if (body == null) {
			return out;
		}
		body.forEach((key, actions) -> {
			AppModule module = AppModule.ofKey(key)
				.orElseThrow(() -> ApiException.invalid("permissions", "Unknown module " + key));
			Set<PermissionAction> set = EnumSet.noneOf(PermissionAction.class);
			if (actions != null) {
				for (String a : actions) {
					set.add(PermissionAction.of(a)
						.orElseThrow(() -> ApiException.invalid("permissions", "Unknown action " + a)));
				}
			}
			if (!set.isEmpty()) {
				set.add(PermissionAction.VIEW);
				out.put(module, set);
			}
		});
		return out;
	}

	/* ---------- Helpers ---------- */

	RoleRow find(long id) {
		return jdbc.sql("SELECT id, key, name, base_role, built_in, description FROM role WHERE id = :id")
			.param("id", id)
			.query((rs, n) -> new RoleRow(rs.getLong("id"), rs.getString("key"), rs.getString("name"),
					rs.getString("base_role"), rs.getBoolean("built_in"), rs.getString("description")))
			.optional()
			.orElseThrow(() -> ApiException.notFound("Role not found"));
	}

	/** Every role, for the user dialogs. */
	List<Map<String, Object>> choices() {
		return jdbc.sql("SELECT id, key, name, base_role, built_in, description FROM role")
			.query((rs, n) -> view(new RoleRow(rs.getLong("id"), rs.getString("key"), rs.getString("name"),
					rs.getString("base_role"), rs.getBoolean("built_in"), rs.getString("description"))))
			.list()
			.stream()
			.sorted(java.util.Comparator.comparing((Map<String, Object> r) -> !(boolean) r.get("builtIn"))
				.thenComparing(r -> ((String) r.get("name")).toLowerCase(Locale.ROOT)))
			.toList();
	}

	private Map<AppModule, Set<PermissionAction>> stored(long id) {
		Map<AppModule, Set<PermissionAction>> out = new EnumMap<>(AppModule.class);
		jdbc.sql("SELECT module, action FROM role_permission WHERE role_id = :id")
			.param("id", id)
			.query((rs, n) -> new String[] { rs.getString("module"), rs.getString("action") })
			.list()
			.forEach(row -> AppModule.ofKey(row[0])
				.ifPresent(m -> PermissionAction.of(row[1])
					.ifPresent(a -> out.computeIfAbsent(m, k -> EnumSet.noneOf(PermissionAction.class)).add(a))));
		return out;
	}

	private static Map<AppModule, Set<PermissionAction>> all() {
		Map<AppModule, Set<PermissionAction>> out = new EnumMap<>(AppModule.class);
		for (AppModule m : AppModule.values()) {
			out.put(m, EnumSet.allOf(PermissionAction.class));
		}
		return out;
	}

	/** module key → action names, in the enums' order. */
	static Map<String, List<String>> keys(Map<AppModule, Set<PermissionAction>> permissions) {
		Map<String, List<String>> out = new LinkedHashMap<>();
		permissions.forEach((m, actions) -> out.put(m.key(), actions.stream().map(Enum::name).toList()));
		return out;
	}

	private static Map<String, Object> view(RoleRow role) {
		Map<String, Object> row = new LinkedHashMap<>();
		row.put("id", role.id());
		row.put("key", role.key());
		row.put("name", role.name());
		row.put("baseRole", role.baseRole());
		row.put("baseRoleName", BASE_ROLES.get(role.baseRole()));
		row.put("builtIn", role.builtIn());
		row.put("description", role.description());
		row.put("editable", !role.isAdministrator());
		return row;
	}

	/** A key made from the name, with a number added when it is taken. */
	private String freeKey(String name) {
		String slug = "custom-" + name.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-").replaceAll("(^-|-$)", "");
		slug = slug.length() > 70 ? slug.substring(0, 70) : slug;
		Set<String> taken = new java.util.HashSet<>(jdbc.sql("SELECT key FROM role WHERE key LIKE :p")
			.param("p", slug + "%")
			.query(String.class)
			.list());
		String key = slug;
		for (int i = 2; taken.contains(key); i++) {
			key = slug + "-" + i;
		}
		return key;
	}

	private static String name(String value) {
		String name = value == null ? "" : value.trim();
		if (name.isEmpty() || name.length() > MAX_NAME) {
			throw ApiException.invalid("name", "Enter the role's name (up to " + MAX_NAME + " characters)");
		}
		return name;
	}

	private static String description(String value) {
		String text = value == null ? "" : value.trim();
		if (text.length() > MAX_DESCRIPTION) {
			throw ApiException.invalid("description", "Keep the description under " + MAX_DESCRIPTION + " characters");
		}
		return text;
	}

	/** For the options call: modules grouped as in the sidebar, with labels. */
	static List<Map<String, Object>> moduleGroups() {
		Map<AppModule.Group, List<Map<String, Object>>> groups = new TreeMap<>();
		for (AppModule m : AppModule.values()) {
			groups.computeIfAbsent(m.group(), g -> new ArrayList<>()).add(Map.of("key", m.key(), "label", m.label()));
		}
		List<Map<String, Object>> out = new ArrayList<>();
		groups.forEach((g, modules) -> out.add(Map.of("key", g.name(), "label", g.label(), "modules", modules)));
		return out;
	}
}
