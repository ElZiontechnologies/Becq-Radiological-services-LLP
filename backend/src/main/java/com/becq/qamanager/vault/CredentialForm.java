package com.becq.qamanager.vault;

/**
 * A new eLORA login as typed by the Admin. The portal and its address are the same for every login, so they are
 * not part of the form.
 */
public record CredentialForm(Long clientId, Long equipmentId, String username, String password) {

	/** Never lets the password reach a log through the record's text. */
	@Override
	public String toString() {
		return "CredentialForm[clientId=" + clientId + ", equipmentId=" + equipmentId + "]";
	}
}
