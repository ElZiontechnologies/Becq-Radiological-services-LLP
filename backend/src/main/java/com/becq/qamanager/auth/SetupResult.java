package com.becq.qamanager.auth;

public sealed interface SetupResult {

	record Created(SessionUser user) implements SetupResult {
	}

	/** An account already exists, so setup is closed. */
	record AlreadyDone() implements SetupResult {
	}

	record Rejected(String reason) implements SetupResult {
	}
}
