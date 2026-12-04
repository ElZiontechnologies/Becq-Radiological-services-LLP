package com.becq.qamanager.vault;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.OptionalLong;

import jakarta.servlet.http.HttpSession;

import com.becq.qamanager.auth.ClientInfo;
import com.becq.qamanager.auth.SessionUser;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Opening and locking the vault. It opens with the current code of any Admin's authenticator, so whoever is
 * not an Admin has to ask one. It stays open for this sign-in until locked or idle for ten minutes.
 */
@Service
public class VaultSessionService {

	static final Duration IDLE = Duration.ofMinutes(10);
	static final String SEEN_AT = "vault.seenAt";

	public record State(boolean allowed, boolean available, boolean open, long idleMinutes) {
	}

	private record Authenticator(long adminId, byte[] secretEnc, long lastUsedStep) {
	}

	private final JdbcClient jdbc;
	private final VaultCrypto crypto;
	private final VaultAccessService access;
	private final VaultAttempts attempts;
	private final VaultAudit audit;

	public VaultSessionService(JdbcClient jdbc, VaultCrypto crypto, VaultAccessService access, VaultAttempts attempts,
			VaultAudit audit) {
		this.jdbc = jdbc;
		this.crypto = crypto;
		this.access = access;
		this.attempts = attempts;
		this.audit = audit;
	}

	public State state(SessionUser user, HttpSession session) {
		boolean allowed = access.isAllowed(user);
		return new State(allowed, crypto.isConfigured(), allowed && isOpen(session), IDLE.toMinutes());
	}

	public void open(SessionUser user, String code, HttpSession session, ClientInfo from) {
		access.requireAllowed(user);
		crypto.requireConfigured();
		List<Authenticator> authenticators = jdbc.sql("""
				SELECT v.user_id, v.secret_enc, coalesce(v.last_used_step, 0) AS last_used_step
				FROM vault_authenticator v JOIN app_user u ON u.id = v.user_id
				WHERE v.secret_enc IS NOT NULL AND NOT v.disabled AND u.active AND u.role = 'ADMIN'""")
			.query((rs, n) -> new Authenticator(rs.getLong("user_id"), rs.getBytes("secret_enc"),
					rs.getLong("last_used_step")))
			.list();
		if (authenticators.isEmpty()) {
			throw new VaultException(HttpStatus.CONFLICT, "No Administrator has an enabled Google Authenticator.", null);
		}
		long[] admin = new long[1];
		boolean right = attempts.attempt(user, from, () -> {
			for (Authenticator a : authenticators) {
				OptionalLong step = Totp.match(crypto.decrypt(a.secretEnc(), AuthenticatorService.purpose(a.adminId())),
						code, Instant.now(), a.lastUsedStep());
				// The update refuses a code that another request used a moment ago.
				if (step.isPresent() && jdbc.sql("""
						UPDATE vault_authenticator SET last_used_step = :step
						WHERE user_id = :id AND coalesce(last_used_step, 0) < :step""")
					.param("step", step.getAsLong())
					.param("id", a.adminId())
					.update() == 1) {
					admin[0] = a.adminId();
					return true;
				}
			}
			return false;
		});
		if (!right) {
			audit.record(user, "OPEN_WRONG_CODE", from, null);
			throw new VaultException(HttpStatus.BAD_REQUEST,
					"Wrong or already used code. Enter the code the app shows now.", "code");
		}
		session.setAttribute(SEEN_AT, System.currentTimeMillis());
		audit.record(user, "OPENED", from, Map.of("adminId", admin[0]));
	}

	/** Refuses unless the vault is open, and starts the idle time again. Every use of the vault goes through this. */
	public void requireOpen(SessionUser user, HttpSession session) {
		access.requireAllowed(user);
		if (!isOpen(session)) {
			session.removeAttribute(SEEN_AT);
			throw new VaultException(HttpStatus.LOCKED, "The vault is locked. Enter a new code to open it.", null);
		}
		session.setAttribute(SEEN_AT, System.currentTimeMillis());
	}

	public void lock(SessionUser user, HttpSession session, ClientInfo from) {
		if (session.getAttribute(SEEN_AT) != null) {
			session.removeAttribute(SEEN_AT);
			audit.record(user, "CLOSED", from, null);
		}
	}

	private static boolean isOpen(HttpSession session) {
		return session.getAttribute(SEEN_AT) instanceof Long seenAt
				&& System.currentTimeMillis() - seenAt < IDLE.toMillis();
	}
}
