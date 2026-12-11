package com.becq.qamanager.settings;

import java.util.Arrays;
import java.util.Optional;

/**
 * Modules an administrator can open or close for each user. The keys are the sidebar routes in
 * {@code frontend/js/app.js}. Dashboard, Staff Management (My work) and Settings are not listed: everyone has the
 * first two, and Settings is for administrators only.
 */
public enum AppModule {

	CLIENT("client-dashboard", "Client Dashboard"),
	EQUIPMENT("equipment-register", "Equipment Register"),
	SRF("srf", "Service Request"),
	CLIENT_FEEDBACK("client-feedback", "Client Feedback"),
	SCHEDULER("scheduler", "Scheduler"),
	QA_TESTING("qa", "QA Testing"),
	REPORTS("reports", "Reports"),
	ULR("service", "ULR"),
	CREDENTIAL_MANAGER("credential-manager", "Credential Manager"),
	COMPLIANCE("compliance", "Compliance"),
	ACCOUNTS("accounts", "Accounts");

	private final String key;
	private final String label;

	AppModule(String key, String label) {
		this.key = key;
		this.label = label;
	}

	public String key() {
		return key;
	}

	public String label() {
		return label;
	}

	public static Optional<AppModule> ofKey(String key) {
		return Arrays.stream(values()).filter(m -> m.key.equals(key)).findFirst();
	}
}
