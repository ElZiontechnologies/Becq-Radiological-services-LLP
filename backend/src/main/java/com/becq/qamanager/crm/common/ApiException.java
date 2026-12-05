package com.becq.qamanager.crm.common;

import org.springframework.http.HttpStatus;

/** A refusal the office staff can act on. The message is shown as is, next to {@code field} when it is set. */
public class ApiException extends RuntimeException {

	private final HttpStatus status;
	private final String field;

	public ApiException(HttpStatus status, String message, String field) {
		super(message);
		this.status = status;
		this.field = field;
	}

	public static ApiException invalid(String field, String message) {
		return new ApiException(HttpStatus.BAD_REQUEST, message, field);
	}

	public static ApiException conflict(String field, String message) {
		return new ApiException(HttpStatus.CONFLICT, message, field);
	}

	public static ApiException notFound(String message) {
		return new ApiException(HttpStatus.NOT_FOUND, message, null);
	}

	public HttpStatus status() {
		return status;
	}

	public String field() {
		return field;
	}
}
