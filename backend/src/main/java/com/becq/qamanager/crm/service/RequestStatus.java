package com.becq.qamanager.crm.service;

import java.util.Map;
import java.util.Set;

/** The only status changes a request can make. Completed and cancelled are final. */
public enum RequestStatus {

	NEW("new"), SCHEDULED("scheduled"), IN_PROGRESS("in progress"), COMPLETED("completed"), CANCELLED("cancelled");

	private static final Map<RequestStatus, Set<RequestStatus>> NEXT = Map.of(
			NEW, Set.of(SCHEDULED, IN_PROGRESS, CANCELLED),
			SCHEDULED, Set.of(NEW, IN_PROGRESS, CANCELLED),
			IN_PROGRESS, Set.of(COMPLETED, CANCELLED),
			COMPLETED, Set.of(),
			CANCELLED, Set.of());

	private final String label;

	RequestStatus(String label) {
		this.label = label;
	}

	public boolean canBecome(RequestStatus next) {
		return NEXT.get(this).contains(next);
	}

	public boolean open() {
		return this != COMPLETED && this != CANCELLED;
	}

	public String label() {
		return label;
	}
}
