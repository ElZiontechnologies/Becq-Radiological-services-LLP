package com.becq.qamanager.compliance.aerb;

/**
 * The machine a new certificate is for, sent with the add form: the hospital, the machine and the ULR (the request
 * item) it is filed against. All empty for a certificate that is not for a machine (the form before V37).
 */
public record AuthorisationLink(Long clientId, Long equipmentId, Long requestItemId) {

	boolean present() {
		return clientId != null || equipmentId != null || requestItemId != null;
	}
}
