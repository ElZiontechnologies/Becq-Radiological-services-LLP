package com.becq.qamanager.auth;

import java.util.Locale;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * First-run setup: while there are no user accounts, the sign-in page offers to create the first
 * administrator. Once any account exists, setup is closed for good.
 */
@Service
public class FirstAdminService {

	private static final String USERNAME_PATTERN = "[a-z0-9._-]{3,64}";

	/** Serialises concurrent setup attempts, so only one administrator can be created. */
	private static final long SETUP_LOCK_KEY = 0x4245_4351_5345_5455L;

	private final JdbcClient jdbc;
	private final PasswordEncoder passwordEncoder;
	private final AuthAuditService audit;

	public FirstAdminService(JdbcClient jdbc, PasswordEncoder passwordEncoder, AuthAuditService audit) {
		this.jdbc = jdbc;
		this.passwordEncoder = passwordEncoder;
		this.audit = audit;
	}

	public boolean isRequired() {
		return !jdbc.sql("SELECT EXISTS (SELECT 1 FROM app_user)").query(Boolean.class).single();
	}

	@Transactional
	public SetupResult createFirstAdmin(SetupRequest request, ClientInfo client) {
		String username = request.username().trim().toLowerCase(Locale.ROOT);
		String name = request.name().trim();
		if (!username.matches(USERNAME_PATTERN)) {
			return new SetupResult.Rejected("Username must be 3-64 characters: lowercase letters, digits, dot, dash or underscore");
		}
		var weakPassword = PasswordPolicy.validate(request.password(), username);
		if (weakPassword.isPresent()) {
			return new SetupResult.Rejected(weakPassword.get());
		}

		jdbc.sql("SELECT pg_advisory_xact_lock(:key)").param("key", SETUP_LOCK_KEY).query().singleRow();
		if (!isRequired()) {
			return new SetupResult.AlreadyDone();
		}

		long id = jdbc.sql("""
				INSERT INTO app_user (username, full_name, role, password_hash)
				VALUES (:username, :name, :role, :hash)
				RETURNING id""")
			.param("username", username)
			.param("name", name)
			.param("role", Roles.ADMIN)
			.param("hash", passwordEncoder.encode(request.password()))
			.query(Long.class)
			.single();

		audit.record(AuthEvent.ADMIN_CREATED, id, username, client);
		return new SetupResult.Created(new SessionUser(id, username, name, Roles.ADMIN));
	}
}
