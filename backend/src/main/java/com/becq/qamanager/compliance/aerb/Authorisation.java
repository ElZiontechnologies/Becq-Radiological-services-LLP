package com.becq.qamanager.compliance.aerb;

import java.time.LocalDate;

import com.becq.qamanager.compliance.common.ValidityStatus;

/**
 * One BECQ AERB authorisation as the API returns it: the AERB certificate file and the SRF certificate file. A
 * certificate for a machine also names the hospital, the machine, the SRF number and the ULR it was filed against;
 * those are null for one saved without a machine. {@code reportId} is the issued QA report with that ULR.
 */
public record Authorisation(long id, String authorisationType, String certificateNo, LocalDate validFrom,
		LocalDate validUntil, Long fileId, String fileName, Long srfFileId, String srfFileName, String remarks,
		ValidityStatus status, long daysLeft, Long clientId, String clientName, Long equipmentId, String machine,
		Long requestItemId, String srfNo, String ulrNo, Long reportId) {

	/** Filed against a machine's ULR: the hospital, machine and ULR are then fixed. */
	public boolean forMachine() {
		return ulrNo != null;
	}
}
