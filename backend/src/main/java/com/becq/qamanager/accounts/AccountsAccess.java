package com.becq.qamanager.accounts;

import java.util.Set;

import com.becq.qamanager.auth.SessionUser;
import com.becq.qamanager.crm.common.Access;
import com.becq.qamanager.crm.common.ApiException;

import org.springframework.http.HttpStatus;

/**
 * PRD section 12: Accounts and Admin keep the books; the Technical Manager may look. TECHNICAL_MANAGER takes effect
 * once that role exists. Engineers never see amounts.
 */
final class AccountsAccess {

	private static final Set<String> MANAGE = Set.of("ADMIN", "ACCOUNTS");
	private static final Set<String> VIEW = Set.of("ADMIN", "ACCOUNTS", "TECHNICAL_MANAGER");

	private AccountsAccess() {
	}

	static boolean canManage(SessionUser user) {
		return Access.has(user, MANAGE);
	}

	static void requireManage(SessionUser user) {
		if (!canManage(user)) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Only Accounts and Admin can change the books", null);
		}
	}

	static void requireView(SessionUser user) {
		if (!Access.has(user, VIEW)) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Your role can't open Accounts", null);
		}
	}
}
