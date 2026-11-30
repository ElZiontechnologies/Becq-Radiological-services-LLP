package com.becq.qamanager.auth;

import java.time.Clock;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

import com.becq.qamanager.config.SecurityProperties;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Counts failed sign-ins per IP address in a fixed time window and blocks the IP once the
 * limit is reached. This slows down password guessing across many usernames, which the
 * per-account lockout alone does not catch.
 *
 * <p>Counts are kept in memory, so they reset on restart and are per instance. If the app is
 * ever scaled to several instances, move this to a shared store such as Redis.
 */
@Component
public class LoginAttemptLimiter {

	private record Window(long startedAtMillis, int failures) {
	}

	private final Map<String, Window> windows = new ConcurrentHashMap<>();
	private final int maxFailures;
	private final long windowMillis;
	private final Clock clock;

	@Autowired
	public LoginAttemptLimiter(SecurityProperties properties) {
		this(properties, Clock.systemUTC());
	}

	LoginAttemptLimiter(SecurityProperties properties, Clock clock) {
		this.maxFailures = properties.ipMaxFailures();
		this.windowMillis = TimeUnit.MINUTES.toMillis(properties.ipWindowMinutes());
		this.clock = clock;
	}

	public boolean isBlocked(String ip) {
		Window window = current(ip);
		return window != null && window.failures() >= maxFailures;
	}

	public long retryAfterSeconds(String ip) {
		Window window = current(ip);
		if (window == null) {
			return 0;
		}
		long remaining = window.startedAtMillis() + windowMillis - clock.millis();
		return Math.max(1, TimeUnit.MILLISECONDS.toSeconds(remaining));
	}

	public void recordFailure(String ip) {
		long now = clock.millis();
		windows.compute(ip, (key, window) -> (window == null || isExpired(window, now))
				? new Window(now, 1)
				: new Window(window.startedAtMillis(), window.failures() + 1));
	}

	@Scheduled(fixedDelay = 5, timeUnit = TimeUnit.MINUTES)
	void evictExpired() {
		long now = clock.millis();
		windows.values().removeIf(window -> isExpired(window, now));
	}

	private Window current(String ip) {
		Window window = windows.get(ip);
		if (window != null && isExpired(window, clock.millis())) {
			windows.remove(ip, window);
			return null;
		}
		return window;
	}

	private boolean isExpired(Window window, long now) {
		return now - window.startedAtMillis() >= windowMillis;
	}
}
