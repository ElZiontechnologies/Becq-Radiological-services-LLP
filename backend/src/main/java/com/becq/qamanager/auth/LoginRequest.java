package com.becq.qamanager.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record LoginRequest(
		@NotBlank @Size(max = 64) String username,
		@NotBlank @Size(max = 128) String password) {

	/** Keeps the password out of logs and error messages. */
	@Override
	public String toString() {
		return "LoginRequest[username=" + username + "]";
	}
}
