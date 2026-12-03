package com.becq.qamanager.scheduler;

import java.time.LocalDate;
import java.util.List;

/**
 * The office books a visit from the Scheduler. Either requestId names a request already waiting for a visit, or
 * clientId and equipmentIds (with serviceType, priority, notes) describe a new one, which is created through the
 * Service module's own rules in the same transaction.
 */
public record BookingForm(Long requestId, Long clientId, List<Long> equipmentIds, String serviceType, String priority,
		String notes, LocalDate visitDate) {
}
