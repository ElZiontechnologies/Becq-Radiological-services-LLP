package com.becq.qamanager.auth;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

import com.becq.qamanager.config.SecurityProperties;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

/**
 * Checks a username and password against the database.
 *
 * <ul>
 * <li>Unknown usernames still run a full Argon2 check against a dummy hash, so response
 * time does not reveal which usernames exist.</li>
 * <li>After too many wrong passwords in a row the account is locked for a while.</li>
 * <li>Too many failures from one IP address are throttled, whatever the username.</li>
 * <li>Old hashes are upgraded to the current Argon2 settings on the next successful sign-in.</li>
 * </ul>
 */
@Service
public class LoginService {

	private final JdbcClient jdbc;
	private final PasswordEncoder passwordEncoder;
	private final LoginAttemptLimiter limiter;
	private final AuthAuditService audit;
	private final SecurityProperties properties;
	private final String dummyHash;

	public LoginService(JdbcClient jdbc, PasswordEncoder passwordEncoder, LoginAttemptLimiter limiter,
			AuthAuditService audit, SecurityProperties properties) {
		this.jdbc = jdbc;
		this.passwordEncoder = passwordEncoder;
		this.limiter = limiter;
		this.audit = audit;
		this.properties = properties;
		this.dummyHash = passwordEncoder.encode(UUID.randomUUID().toString());
	}

	private record UserRow(long id, String username, String fullName, String role, String passwordHash,
			boolean active, OffsetDateTime lockedUntil) {

		static UserRow map(ResultSet rs, int rowNum) throws SQLException {
			return new UserRow(rs.getLong("id"), rs.getString("username"), rs.getString("full_name"),
					rs.getString("role"), rs.getString("password_hash"), rs.getBoolean("active"),
					rs.getObject("locked_until", OffsetDateTime.class));
		}
	}

	public LoginResult login(String rawUsername, String password, ClientInfo client) {
		String username = rawUsername.replaceAll("\\p{Cntrl}", "").trim().toLowerCase(Locale.ROOT);

		if (limiter.isBlocked(client.ip())) {
			audit.record(AuthEvent.LOGIN_THROTTLED, null, username, client);
			return new LoginResult.Throttled(limiter.retryAfterSeconds(client.ip()));
		}

		Optional<UserRow> found = jdbc.sql("""
				SELECT id, username, full_name, role, password_hash, active, locked_until
				FROM app_user
				WHERE username = :username""")
			.param("username", username)
			.query(UserRow::map)
			.optional();

		if (found.isEmpty() || !found.get().active()) {
			passwordEncoder.matches(password, dummyHash);
			return failed(found.map(UserRow::id).orElse(null), username, client);
		}

		UserRow user = found.get();

		if (user.lockedUntil() != null && user.lockedUntil().isAfter(OffsetDateTime.now())) {
			passwordEncoder.matches(password, dummyHash);
			limiter.recordFailure(client.ip());
			audit.record(AuthEvent.LOGIN_LOCKED, user.id(), username, client);
			return new LoginResult.Locked();
		}

		if (!passwordEncoder.matches(password, user.passwordHash())) {
			jdbc.sql("""
					UPDATE app_user SET
					    locked_until = CASE WHEN failed_attempts + 1 >= :maxAttempts
					                        THEN now() + make_interval(mins => :lockMinutes)
					                        ELSE locked_until END,
					    failed_attempts = CASE WHEN failed_attempts + 1 >= :maxAttempts
					                           THEN 0
					                           ELSE failed_attempts + 1 END,
					    updated_at = now()
					WHERE id = :id""")
				.param("maxAttempts", properties.maxFailedAttempts())
				.param("lockMinutes", properties.lockMinutes())
				.param("id", user.id())
				.update();
			return failed(user.id(), username, client);
		}

		if (passwordEncoder.upgradeEncoding(user.passwordHash())) {
			jdbc.sql("UPDATE app_user SET password_hash = :hash, updated_at = now() WHERE id = :id")
				.param("hash", passwordEncoder.encode(password))
				.param("id", user.id())
				.update();
		}

		jdbc.sql("UPDATE app_user SET failed_attempts = 0, locked_until = NULL, last_login_at = now() WHERE id = :id")
			.param("id", user.id())
			.update();
		audit.record(AuthEvent.LOGIN_SUCCESS, user.id(), username, client);
		return new LoginResult.Success(new SessionUser(user.id(), user.username(), user.fullName(), user.role()));
	}

	/** True if the account still exists and is enabled. Checked when a session is resumed. */
	public boolean isActive(long userId) {
		return jdbc.sql("SELECT active FROM app_user WHERE id = :id")
			.param("id", userId)
			.query(Boolean.class)
			.optional()
			.orElse(false);
	}

	private LoginResult failed(Long userId, String username, ClientInfo client) {
		limiter.recordFailure(client.ip());
		audit.record(AuthEvent.LOGIN_FAILED, userId, username, client);
		return new LoginResult.InvalidCredentials();
	}
}
