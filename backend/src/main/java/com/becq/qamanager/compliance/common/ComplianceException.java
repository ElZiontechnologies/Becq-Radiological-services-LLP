package com.becq.qamanager.compliance.common;

import org.springframework.http.HttpStatus;

/** An error the user can fix. The message is shown as is; field names the form field, if any. */
public class ComplianceException extends RuntimeException {

	private final HttpStatus status;
	private final String field;

	public ComplianceException(HttpStatus status, String message, String field) {
		super(message);
		this.status = status;
		this.field = field;
	}

	public static ComplianceException invalid(String field, String message) {
		return new ComplianceException(HttpStatus.BAD_REQUEST, message, field);
	}

	public static ComplianceException notFound(String what) {
		return new ComplianceException(HttpStatus.NOT_FOUND, what + " not found", null);
	}

	public HttpStatus status() {
		return status;
	}

	public String field() {
		return field;
	}
}
