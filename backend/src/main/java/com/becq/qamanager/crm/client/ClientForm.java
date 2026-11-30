package com.becq.qamanager.crm.client;

import java.time.LocalDate;
import java.util.List;

/** What the client form sends. Checked in {@link ClientService}. */
public record ClientForm(String name, String type, String phone, String email, String address, String city,
		String district, String state, String pin, String gstin, String eloraInstituteId, String rsoName,
		String rsoApprovalNo, String nabhStatus, String nabhNo, LocalDate nabhValidUntil, LocalDate nabhNextAssessment,
		List<Contact> contacts) {

	public record Contact(String name, String designation, String phone, String email, Boolean isPrimary) {

		boolean primary() {
			return Boolean.TRUE.equals(isPrimary);
		}
	}
}
