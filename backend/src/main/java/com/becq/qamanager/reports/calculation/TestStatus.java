package com.becq.qamanager.reports.calculation;

public enum TestStatus {
	PASS, FAIL,
	/** Marked "Not applicable" or "Not feasible in this machine". */
	NA,
	/** Readings not entered yet. */
	PENDING
}
