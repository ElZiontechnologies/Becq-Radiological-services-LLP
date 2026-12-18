package com.becq.qamanager.compliance.common;

import java.time.LocalDate;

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

	/** Refuses a missing date, and one that can only be a typing mistake, such as the year 0026. */
	public static void requireDate(LocalDate value, String field, String missing) {
		if (value == null) {
			throw invalid(field, missing);
		}
		if (value.getYear() < 1950 || value.getYear() > 2100) {
			throw invalid(field, "The year must be between 1950 and 2100");
		}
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
