package com.becq.qamanager.reports.calculation;

import java.util.Collection;

/** Result of the whole report. */
public enum Overall {
	PASS, FAIL,
	/** Some tests have no readings and are not marked not applicable. */
	INCOMPLETE;

	static Overall of(Collection<TestStatus> statuses) {
		if (statuses.contains(TestStatus.FAIL)) {
			return FAIL;
		}
		return statuses.contains(TestStatus.PENDING) ? INCOMPLETE : PASS;
	}
}
