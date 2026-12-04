package com.becq.qamanager.crm.common;

import java.util.Set;

import com.becq.qamanager.auth.SessionUser;

import org.springframework.http.HttpStatus;

/** Which roles may change what. Every signed-in user may read. */
public final class Access {

	public static final Set<String> CLIENT_EDIT = Set.of("ADMIN", "ACCOUNTS");
	public static final Set<String> EQUIPMENT_EDIT = Set.of("ADMIN", "ENGINEER");
	public static final Set<String> REQUEST_EDIT = Set.of("ADMIN", "ACCOUNTS");
	/** Notes and "Not tested": the engineers on site do these too. */
	public static final Set<String> REQUEST_WORK = Set.of("ADMIN", "ACCOUNTS", "ENGINEER");
	/** Calls, meetings, notes and follow-ups with a hospital: the office and the engineers who visit. */
	public static final Set<String> CLIENT_WORK = Set.of("ADMIN", "ACCOUNTS", "ENGINEER");
	/** Finance figures, such as the Dashboard's finance section. */
	public static final Set<String> MONEY_READ = Set.of("ADMIN", "ACCOUNTS");
	/** What a client owes, on the client page: ADMIN only, whatever the Accounts module plugs in. */
	public static final Set<String> OUTSTANDING_READ = Set.of("ADMIN");
	/** The client list as CSV: contact details of every client leave the system. */
	public static final Set<String> EXPORT = Set.of("ADMIN", "ACCOUNTS");

	private Access() {
	}

	public static boolean has(SessionUser user, Set<String> roles) {
		return user != null && roles.contains(user.role());
	}

	public static void require(SessionUser user, Set<String> roles) {
		if (!has(user, roles)) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Your role is not allowed to make this change", null);
		}
	}
}
