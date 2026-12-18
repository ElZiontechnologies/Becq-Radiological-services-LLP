package com.becq.qamanager.staff;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.ApiException;
import com.becq.qamanager.crm.common.Checks;
import com.becq.qamanager.crm.common.JsonRow;
import com.becq.qamanager.settings.ActivityLog;
import com.becq.qamanager.settings.UserAdminService;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Staff records: who works for BECQ, their certificates and their sign-in. Managed by Admin and Technical Manager. */
@Service
public class StaffService {

	static final Set<String> MANAGERS = Set.of("ADMIN", "TECHNICAL_MANAGER");
	static final Set<String> CATEGORIES = Set.of("QA_ENGINEER", "TECHNICAL_MANAGER", "RSO", "QUALITY_MANAGER", "ACCOUNTS",
			"ADMIN", "OTHER");

	public record StaffForm(String name, String designation, String category, String qualification, String phone,
			String email, LocalDate joinedOn, Boolean active, String rsoCertificate, LocalDate rsoValidUntil,
			String tldBadge, LocalDate tldNextExchange, Long userId) {
	}

	private static final String SELECT = """
			SELECT s.id, s.name, s.designation, s.category, s.qualification, s.phone, s.email, s.joined_on AS "joinedOn",
			       s.active, s.rso_certificate AS "rsoCertificate", s.rso_valid_until AS "rsoValidUntil",
			       s.tld_badge AS "tldBadge", s.tld_next_exchange AS "tldNextExchange", s.user_id AS "userId",
			       u.username AS "username"
			FROM staff s LEFT JOIN app_user u ON u.id = s.user_id
			""";

	private final JdbcClient jdbc;
	private final ActivityLog activity;
	private final UserAdminService users;

	public StaffService(JdbcClient jdbc, ActivityLog activity, UserAdminService users) {
		this.jdbc = jdbc;
		this.activity = activity;
		this.users = users;
	}

	static boolean isManager(SessionUser user) {
		return user != null && MANAGERS.contains(user.role());
	}

	static void requireManager(SessionUser user) {
		if (!isManager(user)) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Only an Administrator or Technical Manager can do this", null);
		}
	}

	public List<Map<String, Object>> list(SessionUser me) {
		requireManager(me);
		return jdbc.sql(SELECT + "ORDER BY s.active DESC, s.name").query(JsonRow.MAPPER).list();
	}

	/** Sign-ins that are not yet linked to a staff record, plus the one already linked to {@code staffId}. */
	public List<Map<String, Object>> logins(SessionUser me, Long staffId) {
		requireManager(me);
		return jdbc.sql("""
				SELECT u.id, u.full_name AS name, u.username, u.active FROM app_user u
				WHERE (u.active OR EXISTS (SELECT 1 FROM staff c WHERE c.id = :staff AND c.user_id = u.id))
				  AND NOT EXISTS (SELECT 1 FROM staff s WHERE s.user_id = u.id AND s.id IS DISTINCT FROM :staff)
				ORDER BY u.full_name""")
			.param("staff", staffId)
			.query(JsonRow.MAPPER)
			.list();
	}

	/**
	 * Adds a staff member. With {@code login}, also creates their sign-in (username, password, role) and
	 * links it, in one step; creating sign-ins is for Administrators, as in Settings.
	 */
	@Transactional
	public Map<String, Object> create(StaffForm form, UserAdminService.UserForm login, SessionUser me) {
		requireManager(me);
		if (form == null) {
			throw ApiException.invalid("name", "Enter the staff member's name");
		}
		StaffForm f = form;
		if (login != null) {
			long userId = ((Number) users.create(new UserAdminService.UserForm(form.name(), login.username(), login.roleId(),
					true, login.password()), me).get("id")).longValue();
			f = new StaffForm(form.name(), form.designation(), form.category(), form.qualification(), form.phone(),
					form.email(), form.joinedOn(), form.active(), form.rsoCertificate(), form.rsoValidUntil(), form.tldBadge(),
					form.tldNextExchange(), userId);
		}
		long id;
		try {
			id = bind(jdbc.sql("""
					INSERT INTO staff (name, designation, category, qualification, phone, email, joined_on, active,
					                   rso_certificate, rso_valid_until, tld_badge, tld_next_exchange, user_id)
					VALUES (:name, :designation, :category, :qualification, :phone, :email, :joinedOn, :active,
					        :rsoCertificate, :rsoValidUntil, :tldBadge, :tldNextExchange, :userId)
					RETURNING id"""), f).query(Long.class).single();
		}
		catch (DuplicateKeyException ex) {
			throw ApiException.conflict("userId", "That sign-in is already linked to another staff member");
		}
		activity.record(me, "Added staff member " + f.name().trim());
		return Map.of("id", id);
	}

	@Transactional
	public void update(long id, StaffForm f, SessionUser me) {
		requireManager(me);
		int changed;
		try {
			changed = bind(jdbc.sql("""
					UPDATE staff SET name = :name, designation = :designation, category = :category,
					       qualification = :qualification, phone = :phone, email = :email, joined_on = :joinedOn,
					       active = :active, rso_certificate = :rsoCertificate, rso_valid_until = :rsoValidUntil,
					       tld_badge = :tldBadge, tld_next_exchange = :tldNextExchange, user_id = :userId, updated_at = now()
					WHERE id = :id"""), f).param("id", id).update();
		}
		catch (DuplicateKeyException ex) {
			throw ApiException.conflict("userId", "That sign-in is already linked to another staff member");
		}
		if (changed == 0) {
			throw ApiException.notFound("Staff member not found");
		}
		activity.record(me, "Updated staff member " + f.name().trim());
	}

	/** The staff record of a signed-in user, or null when their sign-in is not linked to one. */
	Long staffIdOf(SessionUser user) {
		return jdbc.sql("SELECT id FROM staff WHERE user_id = :id").param("id", user.id()).query(Long.class).optional().orElse(null);
	}

	private static JdbcClient.StatementSpec bind(JdbcClient.StatementSpec sql, StaffForm f) {
		String name = text(f.name(), 120, "name");
		if (name.isEmpty()) {
			throw ApiException.invalid("name", "Enter the staff member's name");
		}
		String category = f.category() == null ? "OTHER" : f.category();
		if (!CATEGORIES.contains(category)) {
			throw ApiException.invalid("category", "Choose a category");
		}
		return sql.param("name", name)
			.param("designation", text(f.designation(), 120, "designation"))
			.param("category", category)
			.param("qualification", text(f.qualification(), 160, "qualification"))
			.param("phone", Objects.requireNonNullElse(Checks.phone(f.phone(), "phone", "Phone"), ""))
			.param("email", Objects.requireNonNullElse(Checks.email(f.email(), 120, "email", "Email"), ""))
			.param("joinedOn", Checks.date(f.joinedOn(), "joinedOn", "Joined on"))
			.param("active", !Boolean.FALSE.equals(f.active()))
			.param("rsoCertificate", text(f.rsoCertificate(), 60, "rsoCertificate"))
			.param("rsoValidUntil", Checks.date(f.rsoValidUntil(), "rsoValidUntil", "Certificate valid until"))
			.param("tldBadge", text(f.tldBadge(), 60, "tldBadge"))
			.param("tldNextExchange", Checks.date(f.tldNextExchange(), "tldNextExchange", "Next TLD exchange"))
			.param("userId", f.userId());
	}

	static String text(String value, int max, String field) {
		String text = value == null ? "" : value.trim();
		if (text.length() > max) {
			throw ApiException.invalid(field, "Keep this under " + (max + 1) + " characters");
		}
		return text;
	}
}
