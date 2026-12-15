package com.becq.qamanager.reports.calculation;

import java.util.Collection;

/** Result of the whole report. */
public enum Overall {
	PASS, FAIL,
	/**
	 * Some tests have no readings and are not marked not applicable, or no test was measured at all (every one marked
	 * not applicable or not feasible): a machine that was not tested does not pass.
	 */
	INCOMPLETE;

	static Overall of(Collection<TestStatus> statuses) {
		if (statuses.contains(TestStatus.FAIL)) {
			return FAIL;
		}
		if (statuses.contains(TestStatus.PENDING) || !statuses.contains(TestStatus.PASS)) {
			return INCOMPLETE;
		}
		return PASS;
	}
}
