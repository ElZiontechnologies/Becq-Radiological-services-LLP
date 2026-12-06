package com.becq.qamanager.admin;

/**
 * Domain exceptions for the administration module, mapped to HTTP status codes
 * by {@link AdminExceptionHandler}.
 */
public final class AdminExceptions {

	private AdminExceptions() {
	}

	public static class BadRequestException extends RuntimeException {
		public BadRequestException(String message) {
			super(message);
		}
	}

	public static class NotFoundException extends RuntimeException {
		public NotFoundException(String message) {
			super(message);
		}
	}

	public static class ConflictException extends RuntimeException {
		public ConflictException(String message) {
			super(message);
		}
	}
}
