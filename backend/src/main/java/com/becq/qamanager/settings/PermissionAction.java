package com.becq.qamanager.settings;

import java.util.Arrays;
import java.util.Optional;

/** What a role may do in a module. Every action other than View needs View on the same module. */
public enum PermissionAction {

	VIEW("View"), CREATE("Create"), UPDATE("Update"), DELETE("Delete"), EXPORT("Export"), APPROVE("Approve");

	private final String label;

	PermissionAction(String label) {
		this.label = label;
	}

	public String label() {
		return label;
	}

	public static Optional<PermissionAction> of(String name) {
		return Arrays.stream(values()).filter(a -> a.name().equals(name)).findFirst();
	}
}
