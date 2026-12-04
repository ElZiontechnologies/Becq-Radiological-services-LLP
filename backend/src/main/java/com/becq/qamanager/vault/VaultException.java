package com.becq.qamanager.vault;

import org.springframework.http.HttpStatus;

/** An error the user can act on. The message is shown as is; field names the form field, if any. */
public class VaultException extends RuntimeException {

	private final HttpStatus status;
	private final String field;

	public VaultException(HttpStatus status, String message, String field) {
		super(message);
		this.status = status;
		this.field = field;
	}

	public HttpStatus status() {
		return status;
	}

	public String field() {
		return field;
	}
}
