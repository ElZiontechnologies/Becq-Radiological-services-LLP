package com.becq.qamanager.vault;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class VaultCryptoTest {

	private static final byte[] PLAIN = "portal secret".getBytes(StandardCharsets.UTF_8);

	private static VaultCrypto withRandomKey() {
		byte[] key = new byte[32];
		new SecureRandom().nextBytes(key);
		return new VaultCrypto(Base64.getEncoder().encodeToString(key));
	}

	@Test
	void decryptsWhatItEncrypted() {
		VaultCrypto crypto = withRandomKey();
		byte[] stored = crypto.encrypt(PLAIN, "password");
		assertThat(crypto.decrypt(stored, "password")).isEqualTo(PLAIN);
		assertThat(crypto.encrypt(PLAIN, "password")).isNotEqualTo(stored);
	}

	@Test
	void refusesAnotherKeyAnotherPurposeAndChangedBytes() {
		VaultCrypto crypto = withRandomKey();
		byte[] stored = crypto.encrypt(PLAIN, "password");
		assertThatThrownBy(() -> withRandomKey().decrypt(stored, "password")).isInstanceOf(IllegalStateException.class);
		assertThatThrownBy(() -> crypto.decrypt(stored, "authenticator")).isInstanceOf(IllegalStateException.class);
		stored[stored.length - 1] ^= 1;
		assertThatThrownBy(() -> crypto.decrypt(stored, "password")).isInstanceOf(IllegalStateException.class);
	}

	@Test
	void isUnavailableWithoutAUsableKey() {
		for (String key : new String[] {"", "not base64 !", "c2hvcnQ="}) {
			VaultCrypto crypto = new VaultCrypto(key);
			assertThat(crypto.isConfigured()).isFalse();
			assertThatThrownBy(() -> crypto.encrypt(PLAIN, "password")).isInstanceOf(IllegalStateException.class);
		}
	}
}
