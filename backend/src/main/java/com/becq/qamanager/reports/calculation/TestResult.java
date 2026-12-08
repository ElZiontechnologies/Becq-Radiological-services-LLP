package com.becq.qamanager.reports.calculation;

/** One row of the summary table: a parameter, what was measured and whether it is within tolerance. */
public record TestResult(String name, TestStatus status, String measured, String tolerance, String specified) {

	static final String NOT_ENTERED = "Readings not entered";

	static TestResult pending(String name, String tolerance, String specified) {
		return new TestResult(name, TestStatus.PENDING, NOT_ENTERED, tolerance, specified);
	}

	static TestResult of(String name, boolean pass, String measured, String tolerance, String specified) {
		return new TestResult(name, pass ? TestStatus.PASS : TestStatus.FAIL, measured, tolerance, specified);
	}

	TestResult notApplicable(String reason) {
		return new TestResult(name, TestStatus.NA, reason, tolerance, specified);
	}
}
