package com.becq.qamanager.compliance.aerb;

import java.time.LocalDate;

import com.becq.qamanager.compliance.common.ValidityStatus;

/** One BECQ AERB authorisation as the API returns it: the AERB certificate file and the SRF certificate file. */
public record Authorisation(long id, String authorisationType, String certificateNo, LocalDate validFrom,
		LocalDate validUntil, Long fileId, String fileName, Long srfFileId, String srfFileName, String remarks,
		ValidityStatus status,
		long daysLeft) {
}
