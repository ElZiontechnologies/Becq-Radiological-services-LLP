package com.becq.qamanager.auth;

public sealed interface LoginResult {

	record Success(SessionUser user) implements LoginResult {
	}

	/** Unknown username, wrong password or disabled account. The caller can't tell which. */
	record InvalidCredentials() implements LoginResult {
	}

	record Locked() implements LoginResult {
	}

	record Throttled(long retryAfterSeconds) implements LoginResult {
	}
}
