package com.becq.qamanager.vault;

import java.nio.charset.StandardCharsets;
import java.time.Instant;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class TotpTest {

	/** The test secret of RFC 6238. Its published codes are 8 digits; ours are the last 6. */
	private static final byte[] SECRET = "12345678901234567890".getBytes(StandardCharsets.US_ASCII);

	@Test
	void makesTheCodesOfTheRfc() {
		assertThat(Totp.code(SECRET, 59 / 30)).isEqualTo("287082");
		assertThat(Totp.code(SECRET, 1111111109L / 30)).isEqualTo("081804");
		assertThat(Totp.code(SECRET, 2000000000L / 30)).isEqualTo("279037");
	}

	@Test
	void allowsOneStepOfClockDifference() {
		assertThat(Totp.match(SECRET, "287082", Instant.ofEpochSecond(59), 0)).hasValue(1);
		assertThat(Totp.match(SECRET, "287082", Instant.ofEpochSecond(89), 0)).hasValue(1);
		assertThat(Totp.match(SECRET, "287082", Instant.ofEpochSecond(120), 0)).isEmpty();
	}

	@Test
	void acceptsACodeOnlyOnce() {
		assertThat(Totp.match(SECRET, "287082", Instant.ofEpochSecond(59), 1)).isEmpty();
	}

	@Test
	void refusesAnythingThatIsNotSixDigits() {
		assertThat(Totp.match(SECRET, null, Instant.ofEpochSecond(59), 0)).isEmpty();
		assertThat(Totp.match(SECRET, "28708", Instant.ofEpochSecond(59), 0)).isEmpty();
		assertThat(Totp.match(SECRET, "abcdef", Instant.ofEpochSecond(59), 0)).isEmpty();
	}

	@Test
	void writesSecretsInBase32() {
		assertThat(Totp.base32(SECRET)).isEqualTo("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
		assertThat(Totp.base32("f".getBytes(StandardCharsets.US_ASCII))).isEqualTo("MY");
	}
}
