package com.becq.qamanager.auth;

import java.util.Locale;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

/**
 * Creates the first administrator on startup, but only when the user table is empty and
 * BOOTSTRAP_ADMIN_USERNAME and BOOTSTRAP_ADMIN_PASSWORD are set. There are no built-in accounts.
 * Remove the variables once the account exists.
 */
@Component
public class AdminBootstrap implements ApplicationRunner {

	private static final Logger log = LoggerFactory.getLogger(AdminBootstrap.class);
	private static final String USERNAME_PATTERN = "[a-z0-9._-]{3,64}";

	private final BootstrapAdminProperties properties;
	private final JdbcClient jdbc;
	private final PasswordEncoder passwordEncoder;

	public AdminBootstrap(BootstrapAdminProperties properties, JdbcClient jdbc, PasswordEncoder passwordEncoder) {
		this.properties = properties;
		this.jdbc = jdbc;
		this.passwordEncoder = passwordEncoder;
	}

	@Override
	public void run(ApplicationArguments args) {
		String username = properties.username() == null ? "" : properties.username().trim().toLowerCase(Locale.ROOT);
		String password = properties.password();
		if (username.isEmpty() || password == null || password.isEmpty()) {
			return;
		}

		long existingUsers = jdbc.sql("SELECT count(*) FROM app_user").query(Long.class).single();
		if (existingUsers > 0) {
			log.warn("BOOTSTRAP_ADMIN_USERNAME/PASSWORD are set but user accounts already exist, so they were ignored. "
					+ "Remove them from the environment.");
			return;
		}

		if (!username.matches(USERNAME_PATTERN)) {
			throw new IllegalStateException("BOOTSTRAP_ADMIN_USERNAME must be 3-64 characters: "
					+ "lowercase letters, digits, dot, dash or underscore");
		}
		PasswordPolicy.validate(password, username).ifPresent(reason -> {
			throw new IllegalStateException("BOOTSTRAP_ADMIN_PASSWORD rejected: " + reason);
		});

		jdbc.sql("""
				INSERT INTO app_user (username, full_name, role, password_hash)
				VALUES (:username, :name, 'ADMIN', :hash)""")
			.param("username", username)
			.param("name", properties.name().trim())
			.param("hash", passwordEncoder.encode(password))
			.update();

		log.warn("Created administrator account '{}'. Remove BOOTSTRAP_ADMIN_PASSWORD from the environment now.",
				username);
	}
}
