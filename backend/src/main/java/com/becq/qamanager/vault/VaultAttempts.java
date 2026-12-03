package com.becq.qamanager.vault;

import com.becq.qamanager.auth.ClientInfo;
import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.config.SecurityProperties;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Locks the vault for a user after too many wrong entries in a row. An attempt is counted before it is
 * checked, so requests sent side by side cannot get more tries than the limit.
 */
@Service
public class VaultAttempts {

	private final JdbcClient jdbc;
	private final VaultAudit audit;
	private final SecurityProperties limits;

	public VaultAttempts(JdbcClient jdbc, VaultAudit audit, SecurityProperties limits) {
		this.jdbc = jdbc;
		this.audit = audit;
		this.limits = limits;
	}

	/**
	 * Runs one try at a password or code. {@code correct} says whether it was right; a right one clears
	 * the count. Must not run inside a transaction, or a refusal would roll the count back.
	 */
	public boolean attempt(SessionUser user, ClientInfo from, Check correct) {
		boolean lastTry = jdbc.sql("""
				INSERT INTO vault_attempt AS a (user_id, failed_attempts) VALUES (:id, 1)
				ON CONFLICT (user_id) DO UPDATE SET
				    failed_attempts = CASE WHEN a.failed_attempts + 1 >= :max THEN 0 ELSE a.failed_attempts + 1 END,
				    locked_until = CASE WHEN a.failed_attempts + 1 >= :max
				                        THEN now() + make_interval(mins => :minutes) END
				WHERE a.locked_until IS NULL OR a.locked_until <= now()
				RETURNING locked_until IS NOT NULL""")
			.param("id", user.id())
			.param("max", limits.maxFailedAttempts())
			.param("minutes", limits.lockMinutes())
			.query(Boolean.class)
			.optional()
			.orElseThrow(this::locked);
		if (correct.test()) {
			jdbc.sql("DELETE FROM vault_attempt WHERE user_id = :id").param("id", user.id()).update();
			return true;
		}
		if (lastTry) {
			audit.record(user, "LOCKED", from, null);
			throw locked();
		}
		return false;
	}

	private VaultException locked() {
		return new VaultException(HttpStatus.LOCKED, "Too many wrong tries. Password Management is locked for you for "
				+ limits.lockMinutes() + " minutes.", null);
	}

	@FunctionalInterface
	public interface Check {
		boolean test();
	}
}
