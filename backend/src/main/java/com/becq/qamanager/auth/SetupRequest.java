package com.becq.qamanager.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** The first administrator account, entered on the setup screen. */
public record SetupRequest(
		@NotBlank @Size(max = 120) String name,
		@NotBlank @Size(max = 64) String username,
		@NotBlank @Size(max = PasswordPolicy.MAX_LENGTH) String password) {

	/** Keeps the password out of logs and error messages. */
	@Override
	public String toString() {
		return "SetupRequest[name=" + name + ", username=" + username + "]";
	}
}
