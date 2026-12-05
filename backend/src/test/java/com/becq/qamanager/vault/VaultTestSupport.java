package com.becq.qamanager.vault;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;

import com.becq.qamanager.auth.ClientInfo;
import com.becq.qamanager.auth.SessionUser;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import static org.assertj.core.api.Assertions.catchThrowableOfType;

/** Runs the vault against the real test database, with a key made for this run. */
@SpringBootTest
@ActiveProfiles("test")
abstract class VaultTestSupport {

	static final String PASSWORD = UUID.randomUUID().toString();
	static final ClientInfo HERE = new ClientInfo("127.0.0.1", "test");

	private static final String KEY = randomKey();

	@DynamicPropertySource
	static void vaultKey(DynamicPropertyRegistry registry) {
		registry.add("app.vault.key", () -> KEY);
	}

	@Autowired
	JdbcClient jdbc;

	@Autowired
	PasswordEncoder passwords;

	@Autowired
	AuthenticatorService authenticator;

	private static String randomKey() {
		byte[] key = new byte[32];
		new SecureRandom().nextBytes(key);
		return Base64.getEncoder().encodeToString(key);
	}

	SessionUser user(String role) {
		String username = "vault-" + UUID.randomUUID().toString().substring(0, 8);
		long id = jdbc.sql("""
				INSERT INTO app_user (username, full_name, role, password_hash)
				VALUES (:name, :name, :role, :hash) RETURNING id""")
			.param("name", username)
			.param("role", role)
			.param("hash", passwords.encode(PASSWORD))
			.query(Long.class)
			.single();
		return new SessionUser(id, username, username, role);
	}

	static byte[] bytes(String base32) {
		byte[] out = new byte[base32.length() * 5 / 8];
		int buffer = 0;
		int bits = 0;
		int next = 0;
		for (char c : base32.toCharArray()) {
			buffer = (buffer << 5) | "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c);
			bits += 5;
			if (bits >= 8) {
				bits -= 8;
				out[next++] = (byte) (buffer >> bits);
			}
		}
		return out;
	}

	/** The code the phone shows, {@code stepsAhead} half-minutes from now. */
	static String code(String secret, int stepsAhead) {
		return Totp.code(bytes(secret), Instant.now().getEpochSecond() / 30 + stepsAhead);
	}

	static HttpStatus refused(Runnable call) {
		return catchThrowableOfType(VaultException.class, call::run).status();
	}
}
