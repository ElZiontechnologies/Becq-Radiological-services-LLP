package com.becq.qamanager.vault;

/**
 * A portal login as typed by the Admin. clientId and equipmentId are used only when adding; a saved login
 * stays where it is. When changing, a blank password keeps the saved one.
 */
public record CredentialForm(Long clientId, Long equipmentId, String portal, String loginUrl, String username,
		String password, String notes) {

	/** Never lets the password reach a log through the record's text. */
	@Override
	public String toString() {
		return "CredentialForm[clientId=" + clientId + ", portal=" + portal + "]";
	}
}
