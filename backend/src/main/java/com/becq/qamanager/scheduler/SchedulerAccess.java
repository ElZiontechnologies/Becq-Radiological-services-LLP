package com.becq.qamanager.scheduler;

import java.util.Set;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.Access;
import com.becq.qamanager.crm.common.ApiException;

import org.springframework.http.HttpStatus;

/**
 * Who may use the Scheduler. BECQ's flow (confirmed by the user, 2 Dec 2026): the office (ACCOUNTS) calls the
 * hospital, fixes the date and books the visit; Admin or Technical Manager then assign the engineer from Staff
 * Management. Engineers see their own visits. TECHNICAL_MANAGER takes effect once that role exists.
 */
final class SchedulerAccess {

	static final String ENGINEER = "ENGINEER";
	private static final Set<String> BOOK = Set.of("ADMIN", "TECHNICAL_MANAGER", "ACCOUNTS");
	private static final Set<String> ASSIGN = Set.of("ADMIN", "TECHNICAL_MANAGER");
	private static final Set<String> VIEW = Set.of("ADMIN", "TECHNICAL_MANAGER", "ACCOUNTS", ENGINEER);

	private SchedulerAccess() {
	}

	static boolean canBook(SessionUser user) {
		return Access.has(user, BOOK);
	}

	static boolean canAssign(SessionUser user) {
		return Access.has(user, ASSIGN);
	}

	static void requireBook(SessionUser user) {
		if (!canBook(user)) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Your role is not allowed to book visits", null);
		}
	}

	static void requireAssign(SessionUser user) {
		if (!canAssign(user)) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Your role is not allowed to assign engineers", null);
		}
	}

	static void requireView(SessionUser user) {
		if (!Access.has(user, VIEW)) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Your role can't open the Scheduler", null);
		}
	}

	/** Other modules' pages show a request's visit to everyone who may open that page. */
	static void requireRead(SessionUser user) {
		if (user == null) {
			throw new ApiException(HttpStatus.UNAUTHORIZED, "Sign in again", null);
		}
	}

	/** Engineers see their own visits only. Null means every visit. */
	static Long ownOnly(SessionUser user) {
		return ENGINEER.equals(user.role()) ? Long.valueOf(user.id()) : null;
	}
}
