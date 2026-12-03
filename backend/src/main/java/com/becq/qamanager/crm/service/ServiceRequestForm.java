package com.becq.qamanager.crm.service;

import java.time.LocalDate;
import java.util.List;

/** What the new-request form sends. Checked in {@link ServiceRequestService}. */
public record ServiceRequestForm(Long clientId, LocalDate requestDate, String priority, String notes, List<Item> items) {

	public record Item(Long equipmentId, String serviceType) {
	}
}
