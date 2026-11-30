package com.becq.qamanager.auth;

import java.io.Serial;
import java.io.Serializable;

import org.springframework.security.core.AuthenticatedPrincipal;

/** The signed-in user as stored in the server-side session. Never holds the password hash. */
public record SessionUser(long id, String username, String name, String role)
		implements AuthenticatedPrincipal, Serializable {

	@Serial
	private static final long serialVersionUID = 1L;

	/** Used by Spring Session to index sessions by user, so they can be revoked per account. */
	@Override
	public String getName() {
		return username;
	}
}
