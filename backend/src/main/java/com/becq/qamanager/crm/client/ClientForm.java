package com.becq.qamanager.crm.client;

import java.time.LocalDate;
import java.util.List;

/** What the client form sends. Checked in {@link ClientService}. */
public record ClientForm(String name, String type, String phone, String email, String address, String city,
		String district, String state, String pin, String gstin, String eloraInstituteId, String rsoName,
		String rsoApprovalNo, String nabhStatus, String nabhNo, LocalDate nabhValidUntil, LocalDate nabhNextAssessment,
		List<Contact> contacts) {

	/** {@code id} is set for a contact that is already saved, so editing keeps it. */
	public record Contact(String name, String designation, String phone, String email, Boolean isPrimary, Long id) {

		boolean primary() {
			return Boolean.TRUE.equals(isPrimary);
		}
	}
}
