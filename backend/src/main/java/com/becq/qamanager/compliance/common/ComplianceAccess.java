package com.becq.qamanager.compliance.common;

import java.util.Set;

import com.becq.qamanager.auth.SessionUser;

import org.springframework.http.HttpStatus;

/**
 * Who may use Compliance. The PRD gives it to the Quality Manager and Technical Manager, with Admin seeing all: the
 * Quality Manager keeps calibrations and certificates up to date, the Technical Manager reads them.
 */
public final class ComplianceAccess {

	public static final Set<String> READ = Set.of("ADMIN", "TECHNICAL_MANAGER", "QUALITY_MANAGER", "VIEWER");
	public static final Set<String> EDIT = Set.of("ADMIN", "QUALITY_MANAGER");

	private ComplianceAccess() {
	}

	public static void require(SessionUser user, Set<String> roles) {
		if (user == null || !roles.contains(user.role())) {
			throw new ComplianceException(HttpStatus.FORBIDDEN, "Your role is not allowed to do this", null);
		}
	}
}
