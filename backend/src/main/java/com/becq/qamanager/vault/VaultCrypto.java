package com.becq.qamanager.vault;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * Encrypts what the vault stores, with AES-256-GCM. The key comes from VAULT_KEY on the server and is
 * never in the database. Without a usable key the rest of the app runs, but the vault cannot be used.
 *
 * <p>Stored form: 12-byte random IV followed by the ciphertext and tag. The purpose is authenticated
 * with the data, so a value copied into another kind of column does not decrypt.
 */
@Component
public class VaultCrypto {

	private static final int KEY_BYTES = 32;
	private static final int IV_BYTES = 12;
	private static final int TAG_BITS = 128;

	private final SecretKey key;
	private final SecureRandom random = new SecureRandom();

	public VaultCrypto(@Value("${app.vault.key:}") String encodedKey) {
		this.key = parse(encodedKey.trim());
	}

	public boolean isConfigured() {
		return key != null;
	}

	/** Refuses a vault action while the server has no usable key. */
	public void requireConfigured() {
		if (key == null) {
			throw new VaultException(HttpStatus.SERVICE_UNAVAILABLE,
					"Password Management is not configured on the server (VAULT_KEY).", null);
		}
	}

	public byte[] encrypt(byte[] plain, String purpose) {
		byte[] iv = new byte[IV_BYTES];
		random.nextBytes(iv);
		try {
			byte[] sealed = cipher(Cipher.ENCRYPT_MODE, iv, purpose).doFinal(plain);
			byte[] stored = Arrays.copyOf(iv, IV_BYTES + sealed.length);
			System.arraycopy(sealed, 0, stored, IV_BYTES, sealed.length);
			return stored;
		}
		catch (GeneralSecurityException ex) {
			throw new IllegalStateException("Could not encrypt", ex);
		}
	}

	public byte[] decrypt(byte[] stored, String purpose) {
		try {
			return cipher(Cipher.DECRYPT_MODE, Arrays.copyOf(stored, IV_BYTES), purpose)
				.doFinal(stored, IV_BYTES, stored.length - IV_BYTES);
		}
		catch (GeneralSecurityException ex) {
			throw new IllegalStateException("Could not decrypt. Is VAULT_KEY the key this value was saved with?", ex);
		}
	}

	private Cipher cipher(int mode, byte[] iv, String purpose) throws GeneralSecurityException {
		if (key == null) {
			throw new IllegalStateException("VAULT_KEY is not set");
		}
		Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
		cipher.init(mode, key, new GCMParameterSpec(TAG_BITS, iv));
		cipher.updateAAD(purpose.getBytes(StandardCharsets.UTF_8));
		return cipher;
	}

	private static SecretKey parse(String encoded) {
		if (encoded.isEmpty()) {
			return null;
		}
		try {
			byte[] bytes = Base64.getDecoder().decode(encoded);
			if (bytes.length == KEY_BYTES) {
				return new SecretKeySpec(bytes, "AES");
			}
		}
		catch (IllegalArgumentException notBase64) {
			// reported below, without echoing the value
		}
		LoggerFactory.getLogger(VaultCrypto.class)
			.error("VAULT_KEY must be 32 random bytes in Base64. Password Management is unavailable.");
		return null;
	}
}
