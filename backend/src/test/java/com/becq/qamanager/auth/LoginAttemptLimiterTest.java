package com.becq.qamanager.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;

import com.becq.qamanager.config.SecurityProperties;
import org.junit.jupiter.api.Test;

class LoginAttemptLimiterTest {

	private static final String IP = "203.0.113.7";

	private static final class MutableClock extends Clock {
		private Instant now = Instant.parse("2026-01-01T00:00:00Z");

		void advance(Duration duration) {
			now = now.plus(duration);
		}

		@Override
		public ZoneOffset getZone() {
			return ZoneOffset.UTC;
		}

		@Override
		public Clock withZone(java.time.ZoneId zone) {
			return this;
		}

		@Override
		public Instant instant() {
			return now;
		}
	}

	private final MutableClock clock = new MutableClock();
	private final LoginAttemptLimiter limiter = new LoginAttemptLimiter(new SecurityProperties(5, 15, 3, 15), clock);

	@Test
	void blocksAfterLimitIsReached() {
		limiter.recordFailure(IP);
		limiter.recordFailure(IP);
		assertThat(limiter.isBlocked(IP)).isFalse();

		limiter.recordFailure(IP);
		assertThat(limiter.isBlocked(IP)).isTrue();
		assertThat(limiter.retryAfterSeconds(IP)).isEqualTo(15 * 60);
	}

	@Test
	void unblocksWhenWindowEnds() {
		for (int i = 0; i < 3; i++) {
			limiter.recordFailure(IP);
		}
		clock.advance(Duration.ofMinutes(15));
		assertThat(limiter.isBlocked(IP)).isFalse();
	}

	@Test
	void otherAddressesAreNotAffected() {
		for (int i = 0; i < 3; i++) {
			limiter.recordFailure(IP);
		}
		assertThat(limiter.isBlocked("198.51.100.1")).isFalse();
	}
}
