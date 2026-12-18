package com.becq.qamanager.crm.client;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * What the client form sends. Checked in {@link ClientService}.
 *
 * @param extra the office's own columns by label: a blank value clears one, and one left out (or null) stays as it is
 */
public record ClientForm(String name, String type, String phone, String email, String address, String city,
		String district, String state, String pin, String gstin, String eloraInstituteId, String rsoName,
		String rsoApprovalNo, String nabhStatus, String nabhNo, LocalDate nabhValidUntil, LocalDate nabhNextAssessment,
		List<Contact> contacts, Map<String, String> extra) {

	public ClientForm(String name, String type, String phone, String email, String address, String city, String district,
			String state, String pin, String gstin, String eloraInstituteId, String rsoName, String rsoApprovalNo,
			String nabhStatus, String nabhNo, LocalDate nabhValidUntil, LocalDate nabhNextAssessment, List<Contact> contacts) {
		this(name, type, phone, email, address, city, district, state, pin, gstin, eloraInstituteId, rsoName, rsoApprovalNo,
				nabhStatus, nabhNo, nabhValidUntil, nabhNextAssessment, contacts, null);
	}

	/** {@code id} is set for a contact that is already saved, so editing keeps it. */
	public record Contact(String name, String designation, String phone, String email, Boolean isPrimary, Long id) {

		boolean primary() {
			return Boolean.TRUE.equals(isPrimary);
		}
	}
}
