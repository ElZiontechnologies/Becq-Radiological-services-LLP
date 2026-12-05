package com.becq.qamanager.reports;

import java.util.List;

/** Errors the reports API turns into HTTP responses (see {@link ReportExceptionHandler}). */
final class ReportExceptions {

	private ReportExceptions() {
	}

	/** 404, also used when the user may not see the report. */
	static class NotFound extends RuntimeException {
		NotFound() {
			super("Report not found");
		}
	}

	/** 403. */
	static class Forbidden extends RuntimeException {
		Forbidden(String message) {
			super(message);
		}
	}

	/** 409: the request does not fit the report's current state. */
	static class Conflict extends RuntimeException {
		Conflict(String message) {
			super(message);
		}
	}

	/** 400 with a message for the user. */
	static class BadRequest extends RuntimeException {
		BadRequest(String message) {
			super(message);
		}
	}

	/** 400: the report cannot be submitted or issued until these are fixed. */
	static class NotReady extends RuntimeException {
		private final List<String> problems;

		NotReady(List<String> problems) {
			super("The report is not complete");
			this.problems = List.copyOf(problems);
		}

		List<String> problems() {
			return problems;
		}
	}
}
