package com.becq.qamanager.compliance.common;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.becq.qamanager.auth.SessionUser;
import org.junit.jupiter.api.Test;

class ComplianceAccessTest {

	private static SessionUser as(String role) {
		return new SessionUser(1L, role.toLowerCase(), role, role);
	}

	@Test
	void qualityManagersKeepComplianceAndTechnicalManagersReadIt() {
		assertThatCode(() -> ComplianceAccess.require(as("QUALITY_MANAGER"), ComplianceAccess.EDIT)).doesNotThrowAnyException();
		assertThatCode(() -> ComplianceAccess.require(as("TECHNICAL_MANAGER"), ComplianceAccess.READ)).doesNotThrowAnyException();
		assertThatThrownBy(() -> ComplianceAccess.require(as("TECHNICAL_MANAGER"), ComplianceAccess.EDIT))
			.isInstanceOf(ComplianceException.class);
		assertThatThrownBy(() -> ComplianceAccess.require(as("ENGINEER"), ComplianceAccess.READ))
			.isInstanceOf(ComplianceException.class);
	}
}
