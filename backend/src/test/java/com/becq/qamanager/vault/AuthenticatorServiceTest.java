package com.becq.qamanager.vault;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;

import com.becq.qamanager.auth.ClientInfo;
import com.becq.qamanager.auth.SessionUser;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

/** Authenticator setup against the real test database. */
@SpringBootTest
@ActiveProfiles("test")
class AuthenticatorServiceTest {

	private static final String PASSWORD = UUID.randomUUID().toString();
	private static final ClientInfo HERE = new ClientInfo("127.0.0.1", "test");

	@DynamicPropertySource
	static void vaultKey(DynamicPropertyRegistry registry) {
		byte[] key = new byte[32];
		new SecureRandom().nextBytes(key);
		String encoded = Base64.getEncoder().encodeToString(key);
		registry.add("app.vault.key", () -> encoded);
	}

	@Autowired
	AuthenticatorService authenticator;

	@Autowired
	JdbcClient jdbc;

	@Autowired
	PasswordEncoder passwords;

	private SessionUser user(String role) {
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

	private static byte[] bytes(String base32) {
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

	private static String codeNow(String secret) {
		return Totp.code(bytes(secret), Instant.now().getEpochSecond() / 30);
	}

	private static HttpStatus refused(Runnable call) {
		return catchThrowableOfType(VaultException.class, call::run).status();
	}

	@Test
	void takesEffectOnlyAfterACodeAndCanBeReset() {
		SessionUser admin = user("ADMIN");
		assertThat(refused(() -> authenticator.setup(admin, "wrong", HERE))).isEqualTo(HttpStatus.BAD_REQUEST);

		AuthenticatorService.Setup setup = authenticator.setup(admin, PASSWORD, HERE);
		assertThat(setup.uri()).startsWith("otpauth://totp/").contains(setup.secret());
		assertThat(authenticator.status(admin).setUp()).isFalse();
		assertThat(jdbc.sql("SELECT pending_enc FROM vault_authenticator WHERE user_id = :id")
			.param("id", admin.id()).query(byte[].class).single()).isNotEqualTo(bytes(setup.secret()));

		authenticator.activate(admin, codeNow(setup.secret()), HERE);
		assertThat(authenticator.status(admin).setUp()).isTrue();
		assertThat(refused(() -> authenticator.setup(admin, PASSWORD, HERE))).isEqualTo(HttpStatus.CONFLICT);

		authenticator.reset(admin, admin.id(), PASSWORD, HERE);
		assertThat(authenticator.status(admin).setUp()).isFalse();
	}

	@Test
	void locksAfterFiveWrongCodes() {
		SessionUser admin = user("ADMIN");
		AuthenticatorService.Setup setup = authenticator.setup(admin, PASSWORD, HERE);
		for (int i = 0; i < 4; i++) {
			assertThat(refused(() -> authenticator.activate(admin, "abc", HERE))).isEqualTo(HttpStatus.BAD_REQUEST);
		}
		assertThat(refused(() -> authenticator.activate(admin, "abc", HERE))).isEqualTo(HttpStatus.LOCKED);
		assertThat(refused(() -> authenticator.activate(admin, codeNow(setup.secret()), HERE))).isEqualTo(HttpStatus.LOCKED);
		assertThat(jdbc.sql("SELECT count(*) FROM vault_audit WHERE user_id = :id AND action = 'LOCKED'")
			.param("id", admin.id()).query(Long.class).single()).isEqualTo(1);
	}

	@Test
	void isForAdminsOnlyEvenWithAnOldAdminSession() {
		SessionUser viewer = user("VIEWER");
		assertThat(refused(() -> authenticator.status(viewer))).isEqualTo(HttpStatus.FORBIDDEN);
		SessionUser stale = new SessionUser(viewer.id(), viewer.username(), viewer.name(), "ADMIN");
		assertThat(refused(() -> authenticator.setup(stale, PASSWORD, HERE))).isEqualTo(HttpStatus.FORBIDDEN);
	}
}
