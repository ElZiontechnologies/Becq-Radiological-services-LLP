package com.becq.qamanager.vault;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.OptionalLong;

import com.becq.qamanager.auth.ClientInfo;
import com.becq.qamanager.auth.SessionUser;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

/**
 * The Google Authenticator of an Admin. Setting up: the Admin enters their login password, gets a new secret
 * to scan, and it takes effect only after a code made from it. The secret is never shown again; a lost phone
 * means a reset and a new setup.
 */
@Service
public class AuthenticatorService {

	public record AdminState(long id, String name, boolean setUp, boolean disabled) {
	}

	/** available is false while the server has no VAULT_KEY. */
	public record Status(boolean available, boolean setUp, List<AdminState> admins) {
	}

	public record Setup(String secret, String uri) {
	}

	private static final String ISSUER = "BECQ%20QA%20Manager";

	private final JdbcClient jdbc;
	private final VaultCrypto crypto;
	private final VaultAttempts attempts;
	private final VaultAudit audit;
	private final VaultAccessService access;
	private final PasswordEncoder passwords;
	private final SecureRandom random = new SecureRandom();

	public AuthenticatorService(JdbcClient jdbc, VaultCrypto crypto, VaultAttempts attempts, VaultAudit audit,
			VaultAccessService access, PasswordEncoder passwords) {
		this.jdbc = jdbc;
		this.crypto = crypto;
		this.attempts = attempts;
		this.audit = audit;
		this.access = access;
		this.passwords = passwords;
	}

	public Status status(SessionUser user) {
		access.requireAdmin(user);
		List<AdminState> admins = jdbc.sql("""
				SELECT u.id, u.full_name, v.activated_at IS NOT NULL AS set_up, coalesce(v.disabled, FALSE) AS disabled
				FROM app_user u LEFT JOIN vault_authenticator v ON v.user_id = u.id
				WHERE u.role = 'ADMIN' AND u.active
				ORDER BY u.full_name, u.id""")
			.query((rs, n) -> new AdminState(rs.getLong("id"), rs.getString("full_name"), rs.getBoolean("set_up"),
					rs.getBoolean("disabled")))
			.list();
		return new Status(crypto.isConfigured(), admins.stream().anyMatch(a -> a.id() == user.id() && a.setUp()), admins);
	}

	public Setup setup(SessionUser user, String password, ClientInfo from) {
		access.requireAdmin(user);
		crypto.requireConfigured();
		requirePassword(user, password, from);
		byte[] secret = Totp.newSecret(random);
		int saved = jdbc.sql("""
				INSERT INTO vault_authenticator AS v (user_id, pending_enc) VALUES (:id, :pending)
				ON CONFLICT (user_id) DO UPDATE SET pending_enc = excluded.pending_enc
				WHERE v.secret_enc IS NULL""")
			.param("id", user.id())
			.param("pending", crypto.encrypt(secret, purpose(user.id())))
			.update();
		if (saved == 0) {
			throw new VaultException(HttpStatus.CONFLICT, "Google Authenticator is already set up. Reset it first.", null);
		}
		audit.record(user, "AUTHENTICATOR_STARTED", from, null);
		String text = Totp.base32(secret);
		return new Setup(text, "otpauth://totp/" + ISSUER + ":" + user.username() + "?secret=" + text + "&issuer=" + ISSUER);
	}

	public void activate(SessionUser user, String code, ClientInfo from) {
		access.requireAdmin(user);
		crypto.requireConfigured();
		byte[] pending = jdbc.sql("SELECT pending_enc FROM vault_authenticator WHERE user_id = :id AND pending_enc IS NOT NULL")
			.param("id", user.id())
			.query(byte[].class)
			.optional()
			.orElseThrow(() -> new VaultException(HttpStatus.CONFLICT, "Start the setup again.", null));
		byte[] secret = crypto.decrypt(pending, purpose(user.id()));
		boolean activated = attempts.attempt(user, from, () -> {
			OptionalLong step = Totp.match(secret, code, Instant.now(), 0);
			// Only the secret the code was checked against may become active.
			return step.isPresent() && jdbc.sql("""
					UPDATE vault_authenticator
					SET secret_enc = pending_enc, pending_enc = NULL, activated_at = now(), last_used_step = :step
					WHERE user_id = :id AND pending_enc = :pending""")
				.param("step", step.getAsLong())
				.param("id", user.id())
				.param("pending", pending)
				.update() == 1;
		});
		if (!activated) {
			audit.record(user, "AUTHENTICATOR_WRONG_CODE", from, null);
			throw new VaultException(HttpStatus.BAD_REQUEST, "Wrong code. Enter the code the app shows now.", "code");
		}
		audit.record(user, "AUTHENTICATOR_ACTIVATED", from, null);
	}

	/** Removes an Admin's authenticator, their own or another's, for example when a phone is lost. */
	public void reset(SessionUser user, long adminId, String password, ClientInfo from) {
		access.requireAdmin(user);
		requirePassword(user, password, from);
		if (jdbc.sql("DELETE FROM vault_authenticator WHERE user_id = :id").param("id", adminId).update() == 0) {
			throw new VaultException(HttpStatus.NOT_FOUND, "Google Authenticator is not set up for this user.", null);
		}
		audit.record(user, "AUTHENTICATOR_RESET", from, Map.of("adminId", adminId));
	}

	/** Switches an Admin's authenticator off or on again. While off, its codes do not open the vault. */
	public void setEnabled(SessionUser user, long adminId, boolean enabled, String password, ClientInfo from) {
		access.requireAdmin(user);
		requirePassword(user, password, from);
		if (jdbc.sql("UPDATE vault_authenticator SET disabled = :disabled WHERE user_id = :id AND secret_enc IS NOT NULL")
			.param("disabled", !enabled)
			.param("id", adminId)
			.update() == 0) {
			throw new VaultException(HttpStatus.NOT_FOUND, "Google Authenticator is not set up for this user.", null);
		}
		audit.record(user, enabled ? "AUTHENTICATOR_ENABLED" : "AUTHENTICATOR_DISABLED", from, Map.of("adminId", adminId));
	}

	private void requirePassword(SessionUser user, String password, ClientInfo from) {
		boolean right = password != null && !password.isEmpty() && password.getBytes(StandardCharsets.UTF_8).length <= 512
				&& attempts.attempt(user, from, () -> passwords.matches(password,
						jdbc.sql("SELECT password_hash FROM app_user WHERE id = :id")
							.param("id", user.id())
							.query(String.class)
							.single()));
		if (!right) {
			audit.record(user, "PASSWORD_CHECK_FAILED", from, null);
			throw new VaultException(HttpStatus.BAD_REQUEST, "Your login password is not correct.", "password");
		}
	}

	static String purpose(long userId) {
		return "authenticator:" + userId;
	}
}
