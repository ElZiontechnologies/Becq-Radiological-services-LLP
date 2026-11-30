package com.becq.qamanager.compliance.aerb;

import java.time.LocalDate;

import com.becq.qamanager.compliance.common.ValidityStatus;

/** One BECQ AERB authorisation as the API returns it. */
public record Authorisation(long id, String authorisationType, String authorisationNo, LocalDate validFrom,
		LocalDate validUntil, Long fileId, String fileName, String remarks, boolean active, ValidityStatus status,
		long daysLeft) {
}
