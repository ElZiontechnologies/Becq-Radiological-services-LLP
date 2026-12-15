package com.becq.qamanager.settings;

import java.util.Arrays;
import java.util.Optional;

/**
 * Modules a role's permissions are given on. The keys are the sidebar routes in {@code frontend/js/app.js}, in the
 * sidebar's order and groups. Dashboard and Settings are not listed: everyone has the Dashboard, and Settings is for
 * administrators only. Staff Management covers its manager parts; everyone keeps "My work".
 */
public enum AppModule {

	CLIENT("client-dashboard", "Client Dashboard", Group.OPERATIONS),
	EQUIPMENT("equipment-register", "Equipment Register", Group.OPERATIONS),
	SRF("srf", "Service Request", Group.OPERATIONS),
	CLIENT_FEEDBACK("client-feedback", "Client Feedback", Group.OPERATIONS),
	QA_TESTING("qa", "QA Testing", Group.QA_REPORTS),
	REPORTS("reports", "Reports", Group.QA_REPORTS),
	ULR("service", "ULR", Group.QA_REPORTS),
	SCHEDULER("scheduler", "Scheduler", Group.QA_REPORTS),
	CREDENTIAL_MANAGER("credential-manager", "Credential Manager", Group.SECURITY),
	COMPLIANCE("compliance", "Compliance", Group.SECURITY),
	ACCOUNTS("accounts", "Accounts", Group.ADMINISTRATION),
	STAFF("staff-management", "Staff Management", Group.ADMINISTRATION);

	/** The sidebar's groups. */
	public enum Group {

		OPERATIONS("Operations"), QA_REPORTS("QA & Reports"), SECURITY("Security & Compliance"),
		ADMINISTRATION("Administration");

		private final String label;

		Group(String label) {
			this.label = label;
		}

		public String label() {
			return label;
		}
	}

	private final String key;
	private final String label;
	private final Group group;

	AppModule(String key, String label, Group group) {
		this.key = key;
		this.label = label;
		this.group = group;
	}

	public String key() {
		return key;
	}

	public String label() {
		return label;
	}

	public Group group() {
		return group;
	}

	public static Optional<AppModule> ofKey(String key) {
		return Arrays.stream(values()).filter(m -> m.key.equals(key)).findFirst();
	}
}
