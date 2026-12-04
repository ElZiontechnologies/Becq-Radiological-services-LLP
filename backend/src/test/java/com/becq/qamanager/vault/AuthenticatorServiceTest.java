package com.becq.qamanager.vault;

import com.becq.qamanager.auth.SessionUser;
import org.junit.jupiter.api.Test;

import org.springframework.http.HttpStatus;

import static org.assertj.core.api.Assertions.assertThat;

class AuthenticatorServiceTest extends VaultTestSupport {

	@Test
	void takesEffectOnlyAfterACodeAndCanBeReset() {
		SessionUser admin = user("ADMIN");
		assertThat(refused(() -> authenticator.setup(admin, "wrong", HERE))).isEqualTo(HttpStatus.BAD_REQUEST);

		AuthenticatorService.Setup setup = authenticator.setup(admin, PASSWORD, HERE);
		assertThat(setup.uri()).startsWith("otpauth://totp/").contains(setup.secret());
		assertThat(authenticator.status(admin).setUp()).isFalse();
		assertThat(jdbc.sql("SELECT pending_enc FROM vault_authenticator WHERE user_id = :id")
			.param("id", admin.id()).query(byte[].class).single()).isNotEqualTo(bytes(setup.secret()));

		authenticator.activate(admin, code(setup.secret(), 0), HERE);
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
		assertThat(refused(() -> authenticator.activate(admin, code(setup.secret(), 0), HERE))).isEqualTo(HttpStatus.LOCKED);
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
