package com.becq.qamanager.vault;

import com.becq.qamanager.auth.SessionUser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpSession;

import static org.assertj.core.api.Assertions.assertThat;

class VaultSessionServiceTest extends VaultTestSupport {

	@Autowired
	VaultSessionService vault;

	@Autowired
	VaultAccessService access;

	SessionUser admin;
	SessionUser manager;
	String secret;

	@BeforeEach
	void anAdminWithAnAuthenticator() {
		jdbc.sql("DELETE FROM vault_authenticator").update();
		admin = user("ADMIN");
		manager = user("VIEWER");
		secret = authenticator.setup(admin, PASSWORD, HERE).secret();
		authenticator.activate(admin, code(secret, -1), HERE);
	}

	@Test
	void aTickedUserOpensWithTheAdminsCodeOnlyOnce() {
		MockHttpSession session = new MockHttpSession();
		assertThat(refused(() -> vault.open(manager, code(secret, 0), session, HERE))).isEqualTo(HttpStatus.FORBIDDEN);
		access.grant(admin, manager.id(), HERE);

		String now = code(secret, 0);
		vault.open(manager, now, session, HERE);
		vault.requireOpen(manager, session);
		assertThat(vault.state(manager, session).open()).isTrue();
		assertThat(refused(() -> vault.open(manager, now, new MockHttpSession(), HERE))).isEqualTo(HttpStatus.BAD_REQUEST);

		access.revoke(admin, manager.id(), HERE);
		assertThat(refused(() -> vault.requireOpen(manager, session))).isEqualTo(HttpStatus.FORBIDDEN);
	}

	@Test
	void aDisabledAuthenticatorDoesNotOpenUntilEnabledAgain() {
		MockHttpSession session = new MockHttpSession();
		authenticator.setEnabled(admin, admin.id(), false, PASSWORD, HERE);
		assertThat(refused(() -> vault.open(admin, code(secret, 0), session, HERE))).isEqualTo(HttpStatus.CONFLICT);
		authenticator.setEnabled(admin, admin.id(), true, PASSWORD, HERE);
		vault.open(admin, code(secret, 0), session, HERE);
		assertThat(vault.state(admin, session).open()).isTrue();
	}

	@Test
	void locksAfterTenIdleMinutesAndOnRequest() {
		MockHttpSession session = new MockHttpSession();
		vault.open(admin, code(secret, 0), session, HERE);
		session.setAttribute(VaultSessionService.SEEN_AT,
				System.currentTimeMillis() - VaultSessionService.IDLE.toMillis());
		assertThat(refused(() -> vault.requireOpen(admin, session))).isEqualTo(HttpStatus.LOCKED);

		vault.open(admin, code(secret, 1), session, HERE);
		vault.lock(admin, session, HERE);
		assertThat(refused(() -> vault.requireOpen(admin, session))).isEqualTo(HttpStatus.LOCKED);
	}

	@Test
	void fiveWrongCodesLockTheUserAndTheAdminSeesIt() {
		access.grant(admin, manager.id(), HERE);
		MockHttpSession session = new MockHttpSession();
		for (int i = 0; i < 4; i++) {
			assertThat(refused(() -> vault.open(manager, "abc", session, HERE))).isEqualTo(HttpStatus.BAD_REQUEST);
		}
		assertThat(refused(() -> vault.open(manager, "abc", session, HERE))).isEqualTo(HttpStatus.LOCKED);
		assertThat(refused(() -> vault.open(manager, code(secret, 0), session, HERE))).isEqualTo(HttpStatus.LOCKED);
		assertThat(access.members(admin)).filteredOn(m -> m.id() == manager.id())
			.singleElement().satisfies(m -> assertThat(m.lockedUntil()).isNotNull());
	}
}
